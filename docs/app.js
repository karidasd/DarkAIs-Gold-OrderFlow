/* DarkAIs-Gold-OrderFlow — 6-Panel Live Order-Flow & GEX Engine */

const state = {
  lang: "en",
  whaleUsd: 5000,
  snapshot: null,
  livePrice: null,
  heatmapHistory: [], // array of { t, mid, bids: [[p,q]], asks: [[p,q]] }
  trades: [],         // array of { t, p, q, usd, side }
  footprint: new Map(), // bucketPrice -> { buy, sell }
  wsConnected: false,
};

function setLang(lang) {
  state.lang = lang;
  document.querySelectorAll("[data-en]").forEach((el) => {
    const val = el.getAttribute(`data-${lang}`);
    if (val) el.textContent = val;
  });
}

function sizeCanvas(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(240, Math.floor(rect.width));
  const h = Math.max(200, Math.floor(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/* 1. HEAT MAP (Rolling L2 Order Book Depth) */
function drawHeatmap() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-heatmap"));
  ctx.clearRect(0, 0, w, h);

  const hist = state.heatmapHistory;
  if (!hist.length) return;

  const prices = [];
  hist.forEach((s) => {
    s.bids.forEach(([p]) => prices.push(p));
    s.asks.forEach(([p]) => prices.push(p));
  });
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = Math.max(maxP - minP, 0.5);

  const padR = 54;
  const plotW = w - padR;
  const colW = Math.max(4, plotW / Math.max(hist.length, 24));

  let maxQ = 0.1;
  hist.forEach((s) => {
    s.bids.forEach(([, q]) => { if (q > maxQ) maxQ = q; });
    s.asks.forEach(([, q]) => { if (q > maxQ) maxQ = q; });
  });

  hist.forEach((snap, idx) => {
    const x = plotW - (hist.length - idx) * colW;
    if (x + colW < 0) return;

    snap.bids.forEach(([p, q]) => {
      const y = h - ((p - minP) / span) * (h - 24) - 12;
      const alpha = Math.min(0.9, 0.15 + (q / maxQ) * 0.8);
      ctx.fillStyle = `rgba(34, 211, 238, ${alpha.toFixed(2)})`;
      ctx.fillRect(x, y - 3, colW + 0.5, 6);
    });

    snap.asks.forEach(([p, q]) => {
      const y = h - ((p - minP) / span) * (h - 24) - 12;
      const alpha = Math.min(0.9, 0.15 + (q / maxQ) * 0.8);
      ctx.fillStyle = `rgba(244, 63, 94, ${alpha.toFixed(2)})`;
      ctx.fillRect(x, y - 3, colW + 0.5, 6);
    });
  });

  // Mid-price line
  ctx.beginPath();
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = 2;
  hist.forEach((snap, idx) => {
    const x = plotW - (hist.length - idx) * colW + colW / 2;
    const y = h - ((snap.mid - minP) / span) * (h - 24) - 12;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Price axis
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px JetBrains Mono";
  for (let i = 0; i <= 4; i++) {
    const p = minP + (span * i) / 4;
    const y = h - ((p - minP) / span) * (h - 24) - 12;
    ctx.fillText(p.toFixed(1), plotW + 6, y + 4);
  }
}

/* 2. VOLUME PROFILE (GC=F) */
function drawVolumeProfile() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-vp"));
  ctx.clearRect(0, 0, w, h);
  const vp = state.snapshot?.volume_profile;
  if (!vp || !vp.bins.length) return;

  const bins = vp.bins;
  const maxV = Math.max(...bins.map((b) => b.total_v), 1);
  const rowH = (h - 20) / bins.length;
  const padL = 56;
  const maxBarW = w - padL - 20;

  bins.forEach((b, i) => {
    const y = h - 10 - (i + 1) * rowH;
    const buyW = (b.buy_v / maxV) * maxBarW;
    const sellW = (b.sell_v / maxV) * maxBarW;

    ctx.fillStyle = "rgba(16, 185, 129, 0.78)";
    ctx.fillRect(padL, y + 1, buyW, Math.max(2, rowH - 2));
    ctx.fillStyle = "rgba(244, 63, 94, 0.72)";
    ctx.fillRect(padL + buyW, y + 1, sellW, Math.max(2, rowH - 2));

    if (Math.abs(b.price - vp.poc) < 0.01) {
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(padL, y + 1, buyW + sellW, Math.max(2, rowH - 2));
      ctx.fillStyle = "#fbbf24";
      ctx.font = "bold 10px JetBrains Mono";
      ctx.fillText(`POC ${b.price.toFixed(1)}`, 4, y + rowH / 2 + 4);
    } else if (i % 5 === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "10px JetBrains Mono";
      ctx.fillText(b.price.toFixed(0), 6, y + rowH / 2 + 4);
    }
  });
}

/* 3. CUMULATIVE VOLUME DELTA (CVD) */
function drawDelta() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-delta"));
  ctx.clearRect(0, 0, w, h);

  const bars = state.snapshot?.bars || [];
  const series = bars.map((b) => b.cum_delta);
  if (state.trades.length) {
    let liveCum = series.length ? series[series.length - 1] : 0;
    state.trades.slice(-40).forEach((tr) => {
      liveCum += tr.side === "buy" ? tr.usd / 100 : -tr.usd / 100;
      series.push(liveCum);
    });
  }
  if (series.length < 2) return;

  const minD = Math.min(...series);
  const maxD = Math.max(...series);
  const span = Math.max(maxD - minD, 1);

  const pad = 16;
  const zeroY = h - pad - ((0 - minD) / span) * (h - pad * 2);
  if (zeroY > pad && zeroY < h - pad) {
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, zeroY);
    ctx.lineTo(w - pad, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.beginPath();
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2.2;
  series.forEach((val, idx) => {
    const x = pad + (idx / (series.length - 1)) * (w - pad * 2);
    const y = h - pad - ((val - minD) / span) * (h - pad * 2);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  const last = series[series.length - 1];
  ctx.fillStyle = last >= 0 ? "#10b981" : "#f43f5e";
  ctx.font = "bold 12px JetBrains Mono";
  ctx.fillText(`CVD: ${last >= 0 ? "+" : ""}${last.toFixed(0)}`, pad, 20);
}

/* 4. NET GAMMA EXPOSURE (GEX) */
function drawGex() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-gex"));
  ctx.clearRect(0, 0, w, h);
  const gex = state.snapshot?.gex;
  if (!gex || !gex.profile.length) return;

  const prof = gex.profile;
  const maxAbs = Math.max(...prof.map((p) => Math.abs(p.net_gex_m)), 0.01);
  const rowH = Math.max(4, (h - 24) / prof.length);
  const midX = w * 0.52;
  const maxHalfW = w * 0.36;

  ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
  ctx.beginPath();
  ctx.moveTo(midX, 10);
  ctx.lineTo(midX, h - 10);
  ctx.stroke();

  prof.forEach((pt, i) => {
    const y = h - 12 - (i + 1) * rowH;
    const barW = (Math.abs(pt.net_gex_m) / maxAbs) * maxHalfW;
    if (pt.net_gex_m >= 0) {
      ctx.fillStyle = "rgba(16, 185, 129, 0.85)";
      ctx.fillRect(midX, y + 1, barW, Math.max(2, rowH - 2));
    } else {
      ctx.fillStyle = "rgba(251, 146, 60, 0.85)";
      ctx.fillRect(midX - barW, y + 1, barW, Math.max(2, rowH - 2));
    }

    if (i % Math.max(1, Math.floor(prof.length / 8)) === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "10px JetBrains Mono";
      ctx.fillText(pt.xau_price.toFixed(0), 6, y + rowH / 2 + 3);
    }
  });

  ctx.fillStyle = "#fbbf24";
  ctx.font = "bold 10px JetBrains Mono";
  ctx.fillText(`HVL ${gex.hvl_xau.toFixed(0)}`, w - 74, 18);
}

/* 5. BIG TRADES (Whale Bubbles + Tape) */
function drawBigTrades() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-big"));
  ctx.clearRect(0, 0, w, h);

  const visible = state.trades.slice(-60);
  if (!visible.length) return;

  const minP = Math.min(...visible.map((t) => t.p));
  const maxP = Math.max(...visible.map((t) => t.p));
  const span = Math.max(maxP - minP, 0.4);
  const pad = 16;

  visible.forEach((tr, idx) => {
    const x = pad + (idx / Math.max(1, visible.length - 1)) * (w - pad * 2);
    const y = h - pad - ((tr.p - minP) / span) * (h - pad * 2);
    const isWhale = tr.usd >= state.whaleUsd;
    const rad = isWhale ? Math.min(18, 5 + Math.sqrt(tr.usd / 1500)) : 3;

    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = tr.side === "buy"
      ? (isWhale ? "rgba(16, 185, 129, 0.8)" : "rgba(16, 185, 129, 0.35)")
      : (isWhale ? "rgba(244, 63, 94, 0.8)" : "rgba(244, 63, 94, 0.35)");
    ctx.fill();
    if (isWhale) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  });

  // Update tape
  const tape = document.getElementById("whale-tape");
  const whales = visible.filter((t) => t.usd >= state.whaleUsd).slice(-14).reverse();
  tape.innerHTML = whales.length
    ? whales.map((t) => `<div class="tape-row ${t.side === "buy" ? "tape-buy" : "tape-sell"}"><span>${t.side.toUpperCase()} $${t.p.toFixed(2)}</span><strong>$${Math.round(t.usd).toLocaleString()}</strong></div>`).join("")
    : `<div class="tape-row" style="color:#94a3b8;">Waiting for >= $${state.whaleUsd.toLocaleString()} prints...</div>`;
}

/* 6. FOOTPRINT (Bid x Ask Imbalance Ladder) */
function drawFootprint() {
  const { ctx, w, h } = sizeCanvas(document.getElementById("cv-footprint"));
  ctx.clearRect(0, 0, w, h);

  const entries = Array.from(state.footprint.entries())
    .sort((a, b) => b[0] - a[0])
    .slice(0, 14);
  if (!entries.length) return;

  const maxSide = Math.max(...entries.flatMap(([, v]) => [v.buy, v.sell]), 1);
  const rowH = (h - 24) / entries.length;
  const midX = w / 2;
  const halfW = w * 0.36;

  entries.forEach(([price, vol], i) => {
    const y = 14 + i * rowH;
    const sellW = (vol.sell / maxSide) * halfW;
    const buyW = (vol.buy / maxSide) * halfW;

    ctx.fillStyle = vol.sell > vol.buy * 2.5 ? "rgba(244, 63, 94, 0.9)" : "rgba(244, 63, 94, 0.55)";
    ctx.fillRect(midX - 36 - sellW, y + 2, sellW, Math.max(4, rowH - 5));

    ctx.fillStyle = vol.buy > vol.sell * 2.5 ? "rgba(16, 185, 129, 0.9)" : "rgba(16, 185, 129, 0.55)";
    ctx.fillRect(midX + 36, y + 2, buyW, Math.max(4, rowH - 5));

    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 10px JetBrains Mono";
    ctx.textAlign = "center";
    ctx.fillText(price.toFixed(1), midX, y + rowH / 2 + 3);
    ctx.textAlign = "left";
  });
}

function renderAll() {
  drawHeatmap();
  drawVolumeProfile();
  drawDelta();
  drawGex();
  drawBigTrades();
  drawFootprint();
}

function addTrade(tr) {
  state.trades.push(tr);
  if (state.trades.length > 250) state.trades.shift();
  state.livePrice = tr.p;
  document.getElementById("kpi-paxg").textContent = `$${tr.p.toFixed(2)}`;

  const bucket = Math.round(tr.p * 2) / 2; // $0.50 footprint buckets
  const prev = state.footprint.get(bucket) || { buy: 0, sell: 0 };
  if (tr.side === "buy") prev.buy += tr.usd;
  else prev.sell += tr.usd;
  state.footprint.set(bucket, prev);
}

function startBinanceWebSocket() {
  const pill = document.getElementById("ws-status");
  try {
    const ws = new WebSocket("wss://stream.binance.com:9443/stream?streams=paxgusdt@depth20@100ms/paxgusdt@aggTrade");
    ws.onopen = () => {
      state.wsConnected = true;
      pill.textContent = "WS: PAXGUSDT 100ms LIVE";
      pill.className = "pill pill-live";
    };
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.stream?.includes("depth20")) {
        const bids = (msg.data.bids || []).slice(0, 18).map(([p, q]) => [parseFloat(p), parseFloat(q)]);
        const asks = (msg.data.asks || []).slice(0, 18).map(([p, q]) => [parseFloat(p), parseFloat(q)]);
        if (bids.length && asks.length) {
          const mid = (bids[0][0] + asks[0][0]) / 2;
          state.heatmapHistory.push({ t: Date.now(), mid, bids, asks });
          if (state.heatmapHistory.length > 48) state.heatmapHistory.shift();
        }
      } else if (msg.stream?.includes("aggTrade")) {
        const p = parseFloat(msg.data.p);
        const q = parseFloat(msg.data.q);
        addTrade({ t: msg.data.T, p, q, usd: p * q, side: msg.data.m ? "sell" : "buy" });
      }
      renderAll();
    };
    ws.onerror = () => {
      pill.textContent = "SNAPSHOT MODE";
      pill.className = "pill pill-warn";
    };
  } catch {
    pill.textContent = "SNAPSHOT MODE";
    pill.className = "pill pill-warn";
  }
}

async function init() {
  setLang("en");
  const res = await fetch("data/gold_flow_snapshot.json");
  const data = await res.json();
  state.snapshot = data;

  document.getElementById("kpi-xau").textContent = `$${data.xau_spot_ref.toFixed(2)}`;
  document.getElementById("kpi-call").textContent = `$${data.gex.call_wall_xau.toFixed(2)}`;
  document.getElementById("kpi-hvl").textContent = `$${data.gex.hvl_xau.toFixed(2)}`;
  document.getElementById("kpi-put").textContent = `$${data.gex.put_wall_xau.toFixed(2)}`;
  document.getElementById("kpi-poc").textContent = `$${data.volume_profile.poc.toFixed(2)}`;
  document.getElementById("updated-at").textContent = `Updated: ${data.updated_at}`;

  if (data.paxg_snapshot?.available) {
    const bids = data.paxg_snapshot.bids || [];
    const asks = data.paxg_snapshot.asks || [];
    if (bids.length && asks.length) {
      const mid = (bids[0][0] + asks[0][0]) / 2;
      for (let i = 0; i < 12; i++) {
        state.heatmapHistory.push({ t: Date.now() - (12 - i) * 1000, mid, bids, asks });
      }
      document.getElementById("kpi-paxg").textContent = `$${mid.toFixed(2)}`;
    }
    (data.paxg_snapshot.trades || []).forEach(addTrade);
  } else {
    document.getElementById("kpi-paxg").textContent = `$${data.xau_spot_ref.toFixed(2)}`;
  }

  renderAll();
  startBinanceWebSocket();
}

document.getElementById("lang-btn").addEventListener("click", () => {
  setLang(state.lang === "en" ? "el" : "en");
});

document.getElementById("whale-threshold").addEventListener("change", (e) => {
  state.whaleUsd = Number(e.target.value) || 5000;
  drawBigTrades();
});

document.getElementById("share-btn").addEventListener("click", async () => {
  const url = window.location.href;
  if (navigator.share) {
    try { await navigator.share({ title: "DarkAIs-Gold-OrderFlow", url }); return; } catch {}
  }
  await navigator.clipboard.writeText(url);
  const btn = document.getElementById("share-btn");
  btn.textContent = "Copied!";
  setTimeout(() => { btn.textContent = "Share"; }, 1800);
});

window.addEventListener("resize", renderAll);
init();
