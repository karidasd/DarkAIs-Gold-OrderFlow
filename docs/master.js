/* DarkAIs-Gold-OrderFlow — Master Execution Chart (Unified Multi-Layer View) */

const state = {
  lang: "en",
  paused: false,
  whaleUsd: 5000,
  snapshot: null,
  livePrice: null,
  latestDepth: { bids: [], asks: [] },
  trades: [],
  mouse: null, // { x, y }
  layers: { gex: true, vp: true, heat: true, whales: true, cvd: true },
};

function setLang(lang) {
  state.lang = lang;
  document.querySelectorAll("[data-en]").forEach((el) => {
    const val = el.getAttribute(`data-${lang}`);
    if (val) el.textContent = val;
  });
}

function drawMaster() {
  const canvas = document.getElementById("cv-master");
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.floor(rect.width));
  const h = Math.max(320, Math.floor(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const data = state.snapshot;
  if (!data || !data.bars?.length) return;

  const bars = data.bars.slice(-90);
  const padL = 16;
  const padR = 88;
  const padT = 22;
  const cvdH = state.layers.cvd ? Math.floor(h * 0.22) : 0;
  const mainH = h - padT - cvdH - 24;
  const plotW = w - padL - padR;

  // Compute price range from candles (+ live price)
  let minP = Math.min(...bars.map((b) => b.l));
  let maxP = Math.max(...bars.map((b) => b.h));
  if (state.livePrice) {
    minP = Math.min(minP, state.livePrice);
    maxP = Math.max(maxP, state.livePrice);
  }
  const margin = Math.max((maxP - minP) * 0.1, 2.0);
  minP -= margin;
  maxP += margin;
  const spanP = Math.max(maxP - minP, 1.0);
  const yOf = (p) => padT + mainH - ((p - minP) / spanP) * mainH;

  // Grid lines
  ctx.strokeStyle = "rgba(30, 45, 74, 0.55)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px JetBrains Mono";
  for (let i = 0; i <= 5; i++) {
    const p = minP + (spanP * i) / 5;
    const y = yOf(p);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(p.toFixed(1), padL + plotW + 8, y + 4);
  }

  // Layer: Volume Profile + Value Area + POC
  if (state.layers.vp && data.volume_profile?.bins?.length) {
    const vp = data.volume_profile;
    const yVah = yOf(Math.min(maxP, Math.max(minP, vp.vah)));
    const yVal = yOf(Math.min(maxP, Math.max(minP, vp.val)));
    ctx.fillStyle = "rgba(129, 140, 248, 0.08)";
    ctx.fillRect(padL, Math.min(yVah, yVal), plotW, Math.abs(yVal - yVah));

    const maxV = Math.max(...vp.bins.map((b) => b.total_v), 1);
    const vpMaxW = Math.min(130, plotW * 0.16);
    const rowH = Math.max(3, mainH / vp.bins.length);
    vp.bins.forEach((b) => {
      if (b.price < minP || b.price > maxP) return;
      const by = yOf(b.price) - rowH / 2;
      const bw = (b.total_v / maxV) * vpMaxW;
      ctx.fillStyle = "rgba(129, 140, 248, 0.25)";
      ctx.fillRect(padL + plotW - bw, by, bw, Math.max(2, rowH - 1));
    });

    if (vp.poc >= minP && vp.poc <= maxP) {
      const yPoc = yOf(vp.poc);
      ctx.strokeStyle = "#818cf8";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yPoc);
      ctx.lineTo(padL + plotW, yPoc);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#818cf8";
      ctx.fillText(`POC $${vp.poc.toFixed(1)}`, padL + 8, yPoc - 5);
    }
  }

  // Layer: GEX Levels (Call Wall, HVL, Put Support)
  if (state.layers.gex && data.gex) {
    const gexLevels = [
      { label: "CALL WALL", price: data.gex.call_wall_xau, color: "#10b981" },
      { label: "HVL (0-GEX)", price: data.gex.hvl_xau, color: "#fbbf24" },
      { label: "PUT SUPPORT", price: data.gex.put_wall_xau, color: "#f43f5e" },
    ];
    gexLevels.forEach((lvl, idx) => {
      if (lvl.price >= minP && lvl.price <= maxP) {
        const ly = yOf(lvl.price);
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(padL, ly);
        ctx.lineTo(padL + plotW, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = lvl.color;
        ctx.font = "bold 10px JetBrains Mono";
        ctx.fillText(`${lvl.label} $${lvl.price.toFixed(1)}`, padL + 120 + idx * 150, ly - 5);
      } else {
        // Off-scale indicator pill at top/bottom edge
        const isAbove = lvl.price > maxP;
        const py = isAbove ? padT + 14 + idx * 16 : padT + mainH - 12 - idx * 16;
        ctx.fillStyle = lvl.color;
        ctx.font = "bold 10px JetBrains Mono";
        ctx.fillText(`${isAbove ? "▲" : "▼"} ${lvl.label}: $${lvl.price.toFixed(1)}`, padL + 8, py);
      }
    });
  }

  // Layer: Live L2 Heat Walls (Bids/Asks from PAXGUSDT)
  if (state.layers.heat) {
    const { bids, asks } = state.latestDepth;
    const allQ = [...bids, ...asks].map(([, q]) => q);
    const maxQ = Math.max(...allQ, 0.1);
    const heatMaxW = 90;
    bids.forEach(([p, q]) => {
      if (p < minP || p > maxP) return;
      const y = yOf(p);
      const bw = (q / maxQ) * heatMaxW;
      ctx.fillStyle = "rgba(34, 211, 238, 0.45)";
      ctx.fillRect(padL + plotW - bw, y - 2, bw, 4);
    });
    asks.forEach(([p, q]) => {
      if (p < minP || p > maxP) return;
      const y = yOf(p);
      const bw = (q / maxQ) * heatMaxW;
      ctx.fillStyle = "rgba(244, 63, 94, 0.45)";
      ctx.fillRect(padL + plotW - bw, y - 2, bw, 4);
    });
  }

  // Candlesticks
  const stepX = plotW / bars.length;
  const candleW = Math.max(3, stepX * 0.62);
  bars.forEach((b, i) => {
    const cx = padL + i * stepX + stepX / 2;
    const up = b.c >= b.o;
    ctx.strokeStyle = up ? "#10b981" : "#f43f5e";
    ctx.fillStyle = up ? "#10b981" : "#f43f5e";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, yOf(b.h));
    ctx.lineTo(cx, yOf(b.l));
    ctx.stroke();

    const topY = yOf(Math.max(b.o, b.c));
    const botY = yOf(Math.min(b.o, b.c));
    ctx.fillRect(cx - candleW / 2, topY, candleW, Math.max(2, botY - topY));
  });

  // Live Price Horizontal Line & Badge
  if (state.livePrice && state.livePrice >= minP && state.livePrice <= maxP) {
    const ly = yOf(state.livePrice);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, ly);
    ctx.lineTo(padL + plotW, ly);
    ctx.stroke();

    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(padL + plotW + 2, ly - 9, 80, 18);
    ctx.fillStyle = "#070b14";
    ctx.font = "bold 11px JetBrains Mono";
    ctx.fillText(`$${state.livePrice.toFixed(1)}`, padL + plotW + 6, ly + 4);
  }

  // Layer: Live Whale Bubbles on right edge
  if (state.layers.whales && state.trades.length) {
    const whales = state.trades.filter((t) => t.usd >= state.whaleUsd).slice(-25);
    whales.forEach((tr, idx) => {
      if (tr.p < minP || tr.p > maxP) return;
      const wx = padL + plotW - 140 + (idx / Math.max(1, whales.length - 1)) * 120;
      const wy = yOf(tr.p);
      const rad = Math.min(16, 5 + Math.sqrt(tr.usd / 1500));
      ctx.beginPath();
      ctx.arc(wx, wy, rad, 0, Math.PI * 2);
      ctx.fillStyle = tr.side === "buy" ? "rgba(16, 185, 129, 0.78)" : "rgba(244, 63, 94, 0.78)";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  // Layer: CVD Sub-Pane
  if (state.layers.cvd) {
    const subTop = padT + mainH + 14;
    const subH = cvdH - 10;
    ctx.strokeStyle = "rgba(30, 45, 74, 0.9)";
    ctx.strokeRect(padL, subTop, plotW, subH);

    const cvdSeries = bars.map((b) => b.cum_delta);
    const minD = Math.min(...cvdSeries);
    const maxD = Math.max(...cvdSeries);
    const spanD = Math.max(maxD - minD, 1);

    ctx.beginPath();
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 2;
    cvdSeries.forEach((val, idx) => {
      const cx = padL + idx * stepX + stepX / 2;
      const cy = subTop + subH - 8 - ((val - minD) / spanD) * (subH - 16);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();

    const lastCvd = cvdSeries[cvdSeries.length - 1];
    ctx.fillStyle = "#22d3ee";
    ctx.font = "bold 11px JetBrains Mono";
    ctx.fillText(`CVD (COMEX 5m): ${lastCvd >= 0 ? "+" : ""}${lastCvd.toFixed(0)}`, padL + 8, subTop + 16);
  }

  // Crosshair on hover
  if (state.mouse && state.mouse.x >= padL && state.mouse.x <= padL + plotW && state.mouse.y >= padT && state.mouse.y <= padT + mainH) {
    ctx.strokeStyle = "rgba(226, 232, 240, 0.35)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(state.mouse.x, padT);
    ctx.lineTo(state.mouse.x, padT + mainH + cvdH);
    ctx.moveTo(padL, state.mouse.y);
    ctx.lineTo(padL + plotW, state.mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const hoverPrice = maxP - ((state.mouse.y - padT) / mainH) * spanP;
    const barIdx = Math.max(0, Math.min(bars.length - 1, Math.floor((state.mouse.x - padL) / stepX)));
    const b = bars[barIdx];
    document.getElementById("hud-readout").textContent =
      `Cursor $${hoverPrice.toFixed(2)} | Bar O:${b.o} H:${b.h} L:${b.l} C:${b.c} Δ:${b.delta >= 0 ? "+" : ""}${b.delta}`;
  }
}

function startWebSocket() {
  const pill = document.getElementById("ws-status");
  try {
    const ws = new WebSocket("wss://stream.binance.com:9443/stream?streams=paxgusdt@depth20@100ms/paxgusdt@aggTrade");
    ws.onopen = () => {
      pill.textContent = "WS: PAXGUSDT 100ms LIVE";
      pill.className = "pill pill-live";
    };
    ws.onmessage = (evt) => {
      if (state.paused) return;
      const msg = JSON.parse(evt.data);
      if (msg.stream?.includes("depth20")) {
        const bids = (msg.data.bids || []).slice(0, 18).map(([p, q]) => [parseFloat(p), parseFloat(q)]);
        const asks = (msg.data.asks || []).slice(0, 18).map(([p, q]) => [parseFloat(p), parseFloat(q)]);
        if (bids.length && asks.length) {
          state.latestDepth = { bids, asks };
          state.livePrice = (bids[0][0] + asks[0][0]) / 2;
        }
      } else if (msg.stream?.includes("aggTrade")) {
        const p = parseFloat(msg.data.p);
        const q = parseFloat(msg.data.q);
        state.livePrice = p;
        state.trades.push({ t: msg.data.T, p, q, usd: p * q, side: msg.data.m ? "sell" : "buy" });
        if (state.trades.length > 200) state.trades.shift();
      }
      drawMaster();
    };
    ws.onclose = () => {
      pill.textContent = "RECONNECTING...";
      pill.className = "pill pill-warn";
      setTimeout(startWebSocket, 3000);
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
  state.livePrice = data.xau_spot_ref;
  if (data.paxg_snapshot?.available) {
    state.latestDepth = { bids: data.paxg_snapshot.bids || [], asks: data.paxg_snapshot.asks || [] };
    state.trades = data.paxg_snapshot.trades || [];
    if (state.latestDepth.bids.length && state.latestDepth.asks.length) {
      state.livePrice = (state.latestDepth.bids[0][0] + state.latestDepth.asks[0][0]) / 2;
    }
  }
  drawMaster();
  startWebSocket();
}

const cv = document.getElementById("cv-master");
cv.addEventListener("mousemove", (e) => {
  const r = cv.getBoundingClientRect();
  state.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
  drawMaster();
});
cv.addEventListener("mouseleave", () => {
  state.mouse = null;
  drawMaster();
});

["gex", "vp", "heat", "whales", "cvd"].forEach((key) => {
  document.getElementById(`tog-${key}`).addEventListener("change", (e) => {
    state.layers[key] = e.target.checked;
    drawMaster();
  });
});

document.getElementById("pause-btn").addEventListener("click", () => {
  state.paused = !state.paused;
  document.getElementById("pause-btn").textContent = state.paused ? "Resume" : "Pause";
});

document.getElementById("whale-threshold").addEventListener("change", (e) => {
  state.whaleUsd = Number(e.target.value) || 5000;
  drawMaster();
});

document.getElementById("lang-btn").addEventListener("click", () => {
  setLang(state.lang === "en" ? "el" : "en");
});

window.addEventListener("resize", drawMaster);
init();
