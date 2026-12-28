/* DarkAIs-Gold-OrderFlow — Master Execution Chart (Live MTF + Zoom/Pan + GEX + CVD) */

const state = {
  lang: "en",
  tf: "5m",
  paused: false,
  whaleUsd: 5000,
  snapshot: null,
  bars: [],            // Live PAXGUSDT bars or fallback GC=F bars
  livePrice: null,
  latestDepth: { bids: [], asks: [] },
  trades: [],
  visibleCount: 80,
  panOffset: 0,        // 0 = pinned to latest bar
  yScale: 1.0,         // TradingView-style Y-axis stretch on right price scale
  dragging: false,
  scalingY: false,
  dragStartX: 0,
  dragStartY: 0,
  dragStartPan: 0,
  dragStartYScale: 1.0,
  mouse: null,
  ws: null,
  layers: { gex: true, vp: true, heat: true, whales: true, cvd: true, playbook: true },
};

function setLang(lang) {
  state.lang = lang;
  document.querySelectorAll("[data-en]").forEach((el) => {
    const val = el.getAttribute(`data-${lang}`);
    if (val) el.textContent = val;
  });
}

function fmtTime(ms) {
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  if (state.tf === "1d") return `${dd}/${mm}`;
  if (state.tf === "4h") return `${dd}/${mm} ${hh}:00`;
  return `${hh}:${mi}`;
}

function getMappedGexLevels() {
  const gex = state.snapshot?.gex;
  if (!gex) return null;
  const gldSpot = gex.gld_spot || 1;
  // Align GLD levels cleanly to live PAXG/Spot price when available
  const ratio = state.livePrice && gldSpot > 0 ? state.livePrice / gldSpot : gex.xau_per_gld_ratio;
  const origRatio = gex.xau_per_gld_ratio || ratio;
  const scale = ratio / origRatio;
  return {
    call: gex.call_wall_xau * scale,
    hvl: gex.hvl_xau * scale,
    put: gex.put_wall_xau * scale,
  };
}

function renderPlaybook(vpocPrice) {
  const el = document.getElementById("pb-content");
  if (!el || !state.layers.playbook || !state.bars.length) return;

  const gex = getMappedGexLevels();
  const spot = state.livePrice || state.bars[state.bars.length - 1].c;
  const recent = state.bars.slice(-14);
  const cvdDelta = recent.reduce((acc, b) => acc + (b.delta || 0), 0);
  const priceChg = recent[recent.length - 1].c - recent[0].o;

  // ATR(14) & Session VWAP
  let trSum = 0;
  let pvSum = 0;
  let vSum = 0;
  for (let i = 0; i < recent.length; i++) {
    const b = recent[i];
    const prevC = i > 0 ? recent[i - 1].c : b.o;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - prevC), Math.abs(b.l - prevC));
    trSum += tr;
    const tp = (b.h + b.l + b.c) / 3;
    const v = b.v || 1;
    pvSum += tp * v;
    vSum += v;
  }
  const atr = Math.max(0.5, trSum / recent.length);
  const vwap = pvSum / (vSum || 1);

  // L2 Order Book Imbalance & Biggest Walls
  const bids = state.latestDepth?.bids || [];
  const asks = state.latestDepth?.asks || [];
  const bidVol = bids.reduce((s, [, q]) => s + q, 0);
  const askVol = asks.reduce((s, [, q]) => s + q, 0);
  const totBook = bidVol + askVol || 1;
  const bidPct = Math.round((bidVol / totBook) * 100);
  const askPct = 100 - bidPct;
  const topBidWall = bids.length ? bids.reduce((a, b) => (b[1] > a[1] ? b : a), bids[0]) : null;
  const topAskWall = asks.length ? asks.reduce((a, b) => (b[1] > a[1] ? b : a), asks[0]) : null;

  // Whale Flow
  const whales = state.trades.filter((t) => t.usd >= state.whaleUsd).slice(-25);
  const buyWhales = whales.filter((t) => t.side === "buy").length;
  const sellWhales = whales.filter((t) => t.side === "sell").length;

  // 5-Factor Deterministic Confluence Score (-5 to +5) & Realistic Order-Flow UP/DOWN Bias (28%-72%)
  let score = 0;
  score += spot >= vwap ? 1 : -1;
  score += spot >= vpocPrice ? 1 : -1;
  score += cvdDelta > 0 ? 1 : cvdDelta < 0 ? -1 : 0;
  score += bidPct >= 55 ? 1 : askPct >= 55 ? -1 : 0;
  score += buyWhales > sellWhales ? 1 : sellWhales > buyWhales ? -1 : 0;

  const isNegGamma = gex ? spot < gex.hvl : false;
  const nearPut = gex ? Math.abs(spot - gex.put) <= Math.max(8, atr * 2.5) : false;
  const belowPut = gex ? spot < gex.put : false;
  const nearCall = gex ? Math.abs(spot - gex.call) <= Math.max(8, atr * 2.5) : false;
  const absorption = priceChg >= -atr * 0.4 && cvdDelta < 0;
  const distribution = priceChg <= atr * 0.4 && cvdDelta > 0;

  let rawBias = 0;
  rawBias += spot >= vwap ? 1.0 : -1.0;
  rawBias += spot >= vpocPrice ? 1.0 : -1.0;
  rawBias += cvdDelta > 0 ? 1.2 : cvdDelta < 0 ? -1.2 : 0;
  rawBias += (bidPct - 50) / 25;
  rawBias += buyWhales > sellWhales ? 1.0 : sellWhales > buyWhales ? -1.0 : 0;
  if (belowPut) rawBias -= 1.0;
  else if (nearPut) rawBias += 0.8;
  else if (nearCall) rawBias -= 0.8;
  if (absorption) rawBias += 0.6;
  if (distribution) rawBias -= 0.6;

  const pUp = Math.max(28, Math.min(72, Math.round(100 / (1 + Math.exp(-0.22 * rawBias)))));
  const pDown = 100 - pUp;

  const isEl = state.lang === "el";
  const tfUp = state.tf.toUpperCase();

  if (!gex) {
    el.innerHTML = `<div class="pb-card">Waiting for GEX levels...</div>`;
    return;
  }

  const regimeBadge = isNegGamma
    ? `<span class="pb-badge pb-neg">${isEl ? "NEGATIVE GAMMA (Υψηλή Μεταβλητότητα)" : "NEGATIVE GAMMA (High Volatility)"}</span>`
    : `<span class="pb-badge pb-pos">${isEl ? "POSITIVE GAMMA (Ήρεμο Range)" : "POSITIVE GAMMA (Dampened Range)"}</span>`;

  let confLabel = "";
  let confColor = "var(--gold)";
  if (score >= 3) {
    confLabel = isEl ? `ΑΛΛΗΛΟΥΧΙΑ: ΑΝΟΔΙΚΗ (+${score}/5)` : `CONFLUENCE: BULLISH (+${score}/5)`;
    confColor = "var(--emerald)";
  } else if (score <= -3) {
    confLabel = isEl ? `ΑΛΛΗΛΟΥΧΙΑ: ΚΑΘΟΔΙΚΗ (${score}/5)` : `CONFLUENCE: BEARISH (${score}/5)`;
    confColor = "var(--rose)";
  } else {
    confLabel = isEl ? `ΑΛΛΗΛΟΥΧΙΑ: ΜΙΚΤΗ (${score >= 0 ? "+" : ""}${score}/5 — ΑΝΑΜΟΝΗ)` : `CONFLUENCE: MIXED (${score >= 0 ? "+" : ""}${score}/5 — WAIT)`;
  }

  let locText = "";
  if (belowPut) {
    locText = isEl
      ? `Η τιμή (<strong>$${spot.toFixed(1)}</strong>) έσπασε κάτω από <strong>Put Support ($${gex.put.toFixed(1)})</strong> — αυξημένος κίνδυνος καθοδικής επιτάχυνσης.`
      : `Spot (<strong>$${spot.toFixed(1)}</strong>) broke below <strong>Put Support ($${gex.put.toFixed(1)})</strong> — elevated downside acceleration risk.`;
  } else if (nearPut) {
    locText = isEl
      ? `Η τιμή (<strong>$${spot.toFixed(1)}</strong>) ακουμπάει το <strong>Put Support ($${gex.put.toFixed(1)})</strong>. Αν κρατήσει: στόχος <strong>VPOC ($${vpocPrice.toFixed(1)})</strong> &amp; <strong>HVL ($${gex.hvl.toFixed(1)})</strong>.`
      : `Spot (<strong>$${spot.toFixed(1)}</strong>) is testing <strong>Put Support ($${gex.put.toFixed(1)})</strong>. Hold targets <strong>VPOC ($${vpocPrice.toFixed(1)})</strong> &amp; <strong>HVL ($${gex.hvl.toFixed(1)})</strong>.`;
  } else if (nearCall) {
    locText = isEl
      ? `Η τιμή (<strong>$${spot.toFixed(1)}</strong>) πλησιάζει το <strong>Call Wall ($${gex.call.toFixed(1)})</strong> — ζώνη αντίστασης dealers.`
      : `Spot (<strong>$${spot.toFixed(1)}</strong>) is near <strong>Call Wall ($${gex.call.toFixed(1)})</strong> — dealer resistance zone.`;
  } else {
    locText = isEl
      ? `Spot <strong>$${spot.toFixed(1)}</strong> vs VWAP <strong>$${vwap.toFixed(1)}</strong> &amp; VPOC <strong>$${vpocPrice.toFixed(1)}</strong> (Put <strong>$${gex.put.toFixed(1)}</strong> / Call <strong>$${gex.call.toFixed(1)}</strong>).`
      : `Spot <strong>$${spot.toFixed(1)}</strong> vs VWAP <strong>$${vwap.toFixed(1)}</strong> &amp; VPOC <strong>$${vpocPrice.toFixed(1)}</strong> (Put <strong>$${gex.put.toFixed(1)}</strong> / Call <strong>$${gex.call.toFixed(1)}</strong>).`;
  }

  const flowColor = cvdDelta >= 0 ? "var(--emerald)" : "var(--rose)";
  const wallInfo = topBidWall && topAskWall
    ? `<br/>L2 Book: <strong style="color:var(--cyan)">Bid ${bidPct}%</strong> (wall $${topBidWall[0].toFixed(1)}) / <strong style="color:var(--rose)">Ask ${askPct}%</strong> (wall $${topAskWall[0].toFixed(1)})`
    : "";
  const anomNote = absorption
    ? (isEl ? `<br/><em>⚡ Πιθανό Absorption: πουλάνε επιθετικά, αλλά η τιμή αντέχει.</em>` : `<br/><em>⚡ Potential Absorption: heavy selling absorbed by bids.</em>`)
    : distribution
    ? (isEl ? `<br/><em>⚠️ Πιθανό Distribution: αγοράζουν, αλλά η τιμή δεν ανεβαίνει.</em>` : `<br/><em>⚠️ Potential Distribution: buying absorbed by overhead asks.</em>`)
    : "";

  const flowText = isEl
    ? `CVD (${tfUp}): <strong style="color:${flowColor}">${cvdDelta >= 0 ? "+" : ""}${cvdDelta.toFixed(1)}</strong> • Whales: <strong style="color:var(--emerald)">${buyWhales}B</strong> / <strong style="color:var(--rose)">${sellWhales}S</strong>${wallInfo}${anomNote}`
    : `CVD (${tfUp}): <strong style="color:${flowColor}">${cvdDelta >= 0 ? "+" : ""}${cvdDelta.toFixed(1)}</strong> • Whales: <strong style="color:var(--emerald)">${buyWhales}B</strong> / <strong style="color:var(--rose)">${sellWhales}S</strong>${wallInfo}${anomNote}`;

  const stopDist = atr * 1.1;
  const longStop = (spot - stopDist).toFixed(1);
  const longTgt = Math.min(gex.call, spot + stopDist * 2.0).toFixed(1);
  const shortStop = (spot + stopDist).toFixed(1);
  const shortTgt = Math.max(gex.put, spot - stopDist * 2.0).toFixed(1);

  const ruleText = isEl
    ? `ATR(${tfUp}): <strong>$${atr.toFixed(2)}</strong> • 1R Stop: <strong>$${stopDist.toFixed(2)}</strong><br/>• <strong>Long Trigger:</strong> Πάνω από VWAP/VPOC + θετικό CVD (SL $${longStop} → TP $${longTgt})<br/>• <strong>Short Trigger:</strong> Κάτω από VWAP + αρνητικό CVD (SL $${shortStop} → TP $${shortTgt})`
    : `ATR(${tfUp}): <strong>$${atr.toFixed(2)}</strong> • 1R Stop: <strong>$${stopDist.toFixed(2)}</strong><br/>• <strong>Long Trigger:</strong> Above VWAP/VPOC + rising CVD (SL $${longStop} → TP $${longTgt})<br/>• <strong>Short Trigger:</strong> Below VWAP + falling CVD (SL $${shortStop} → TP $${shortTgt})`;

  const probHtml = `
    <div class="prob-wrap">
      <div class="prob-labels">
        <span style="color:var(--emerald);">▲ UP ${pUp}%</span>
        <span style="color:var(--muted);font-size:0.64rem;">${isEl ? "Flow Bias (Όχι εγγύηση)" : "Flow Bias (Not certainty)"}</span>
        <span style="color:var(--rose);">DOWN ${pDown}% ▼</span>
      </div>
      <div class="prob-bar">
        <div class="prob-up" style="width:${pUp}%;"></div>
        <div class="prob-down" style="width:${pDown}%;"></div>
      </div>
    </div>
  `;

  el.innerHTML = `
    <div class="pb-card">
      <div class="pb-title" style="color:var(--cyan);">${isEl ? `LIVE ΑΝΑΛΥΣΗ (${tfUp})` : `LIVE STRUCTURE (${tfUp})`}</div>
      ${regimeBadge}
      ${probHtml}
      <div class="pb-title" style="color:${confColor}; margin-top:2px;">${confLabel}</div>
      <div>${locText}</div>
    </div>
    <div class="pb-card">
      <div class="pb-title" style="color:var(--gold);">${isEl ? "ΡΟΗ ΕΝΤΟΛΩΝ & L2 ΒΑΘΟΣ" : "ORDER FLOW & L2 DEPTH"}</div>
      <div>${flowText}</div>
    </div>
    <div class="pb-card">
      <div class="pb-title" style="color:var(--emerald);">${isEl ? "ΣΕΝΑΡΙΑ ΕΚΤΕΛΕΣΗΣ (2R)" : "EXECUTION PLAYBOOK (2R)"}</div>
      <div>${ruleText}</div>
    </div>
  `;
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

  if (!state.bars.length) return;

  const total = state.bars.length;
  const count = Math.min(total, Math.max(20, state.visibleCount));
  const maxPan = Math.max(0, total - count);
  state.panOffset = Math.max(0, Math.min(maxPan, state.panOffset));

  const endIdx = total - state.panOffset;
  const startIdx = Math.max(0, endIdx - count);
  const bars = state.bars.slice(startIdx, endIdx);

  const padL = 16;
  const padR = 88;
  const padT = 22;
  const padB = 22;
  const cvdH = state.layers.cvd ? Math.floor((h - padB) * 0.22) : 0;
  const mainH = h - padT - padB - cvdH - (cvdH ? 14 : 0);
  const plotW = w - padL - padR;

  let minP = Math.min(...bars.map((b) => b.l));
  let maxP = Math.max(...bars.map((b) => b.h));
  if (state.livePrice && state.panOffset === 0) {
    minP = Math.min(minP, state.livePrice);
    maxP = Math.max(maxP, state.livePrice);
  }
  const baseSpan = Math.max(maxP - minP, 1.0);
  const midP = (minP + maxP) / 2;
  const halfSpan = (baseSpan * 0.6 * state.yScale);
  minP = midP - halfSpan;
  maxP = midP + halfSpan;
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

  // Compute dynamic VPOC over visible bars (used by both VP overlay & Live Playbook)
  const vpBinsCount = 28;
  const vpStep = spanP / vpBinsCount;
  const vpBins = Array.from({ length: vpBinsCount }, (_, i) => ({
    price: minP + (i + 0.5) * vpStep,
    tot: 0,
  }));
  bars.forEach((b) => {
    const idx = Math.max(0, Math.min(vpBinsCount - 1, Math.floor((b.c - minP) / vpStep)));
    vpBins[idx].tot += b.v || 1;
  });
  const vpMaxV = Math.max(...vpBins.map((x) => x.tot), 1);
  const vpPocBin = vpBins.reduce((a, b) => (b.tot > a.tot ? b : a), vpBins[0]);
  state._lastVpoc = vpPocBin.price;

  // Layer: Volume Profile (computed dynamically over visible bars)
  if (state.layers.vp) {
    const vpMaxW = Math.min(130, plotW * 0.16);
    const rowH = Math.max(3, mainH / vpBinsCount);

    vpBins.forEach((b) => {
      const by = yOf(b.price) - rowH / 2;
      const bw = (b.tot / vpMaxV) * vpMaxW;
      ctx.fillStyle = b === vpPocBin ? "rgba(251, 191, 36, 0.35)" : "rgba(129, 140, 248, 0.24)";
      ctx.fillRect(padL + plotW - bw, by, bw, Math.max(2, rowH - 1));
    });

    const yPoc = yOf(vpPocBin.price);
    ctx.strokeStyle = "#818cf8";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, yPoc);
    ctx.lineTo(padL + plotW, yPoc);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#818cf8";
    ctx.fillText(`VPOC $${vpPocBin.price.toFixed(1)}`, padL + 8, yPoc - 5);
  }

  // Layer: GEX Levels (mapped to current PAXG/Spot basis)
  const mappedGex = getMappedGexLevels();
  if (state.layers.gex && mappedGex) {
    const gexLevels = [
      { label: "CALL WALL", price: mappedGex.call, color: "#10b981" },
      { label: "HVL (0-GEX)", price: mappedGex.hvl, color: "#fbbf24" },
      { label: "PUT SUPPORT", price: mappedGex.put, color: "#f43f5e" },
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
        const lx = plotW < 520 ? padL + 8 : Math.min(padL + plotW - 140, padL + 115 + idx * 145);
        ctx.fillText(`${lvl.label} $${lvl.price.toFixed(1)}`, lx, ly - 5);
      } else {
        const isAbove = lvl.price > maxP;
        const py = isAbove ? padT + 14 + idx * 15 : padT + mainH - 12 - idx * 15;
        ctx.fillStyle = lvl.color;
        ctx.font = "bold 10px JetBrains Mono";
        ctx.fillText(`${isAbove ? "▲" : "▼"} ${lvl.label}: $${lvl.price.toFixed(1)}`, padL + 8, py);
      }
    });
  }

  // Layer: Live L2 Heat Walls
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
  const candleW = Math.max(2.5, stepX * 0.62);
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

  // Live Price Horizontal Line & Right-Axis Badge
  if (state.livePrice && state.livePrice >= minP && state.livePrice <= maxP) {
    const ly = yOf(state.livePrice);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.3;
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

  // Layer: Whale Bubbles (aligned to actual candle timestamp so zoom & pan move them accurately)
  if (state.layers.whales && state.trades.length) {
    const firstT = bars[0].t;
    const barMs = bars.length > 1 ? Math.max(60000, bars[1].t - bars[0].t) : 300000;
    const lastEnd = bars[bars.length - 1].t + barMs;
    const whales = state.trades.filter((t) => t.usd >= state.whaleUsd && t.t >= firstT && t.t <= lastEnd).slice(-40);
    whales.forEach((tr) => {
      if (tr.p < minP || tr.p > maxP) return;
      let barIdx = bars.length - 1;
      for (let i = bars.length - 1; i >= 0; i--) {
        if (tr.t >= bars[i].t) {
          barIdx = i;
          break;
        }
      }
      const wx = padL + barIdx * stepX + stepX / 2;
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
    const subH = cvdH;
    ctx.strokeStyle = "rgba(30, 45, 74, 0.9)";
    ctx.strokeRect(padL, subTop, plotW, subH);

    let run = 0;
    const cvdSeries = bars.map((b) => {
      run += b.delta || 0;
      return run;
    });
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
    ctx.fillText(`CVD (${state.tf.toUpperCase()}): ${lastCvd >= 0 ? "+" : ""}${lastCvd.toFixed(1)}`, padL + 8, subTop + 16);
  }

  // Time Axis (bottom)
  ctx.fillStyle = "#94a3b8";
  ctx.font = "10px JetBrains Mono";
  const labelStep = Math.max(1, Math.floor(bars.length / 7));
  for (let i = 0; i < bars.length; i += labelStep) {
    const cx = padL + i * stepX + stepX / 2;
    ctx.fillText(fmtTime(bars[i].t), cx - 14, h - 6);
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
    // TradingView-style right-axis cursor price pill
    ctx.fillStyle = "#334155";
    ctx.fillRect(padL + plotW + 2, state.mouse.y - 9, 80, 18);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 10px JetBrains Mono";
    ctx.fillText(`$${hoverPrice.toFixed(1)}`, padL + plotW + 6, state.mouse.y + 4);

    const barIdx = Math.max(0, Math.min(bars.length - 1, Math.floor((state.mouse.x - padL) / stepX)));
    const b = bars[barIdx];
    document.getElementById("hud-readout").textContent =
      `${fmtTime(b.t)} | $${hoverPrice.toFixed(2)} | O:${b.o.toFixed(1)} H:${b.h.toFixed(1)} L:${b.l.toFixed(1)} C:${b.c.toFixed(1)} Δ:${b.delta >= 0 ? "+" : ""}${b.delta.toFixed(1)}`;
  }

  renderPlaybook(state._lastVpoc || (state.livePrice || bars[bars.length - 1].c));
}

async function loadKlines(tf) {
  state.tf = tf;
  state.panOffset = 0;
  state.yScale = 1.0;
  try {
    const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${tf}&limit=300`);
    if (res.ok) {
      const raw = await res.json();
      state.bars = raw.map((k) => {
        const v = parseFloat(k[5]);
        const buyV = parseFloat(k[9]);
        const sellV = Math.max(0, v - buyV);
        return {
          t: k[0],
          o: parseFloat(k[1]),
          h: parseFloat(k[2]),
          l: parseFloat(k[3]),
          c: parseFloat(k[4]),
          v,
          buy_v: buyV,
          sell_v: sellV,
          delta: buyV - sellV,
        };
      });
      state.livePrice = state.bars[state.bars.length - 1].c;
      drawMaster();
      return;
    }
  } catch {}
  if (state.snapshot?.bars?.length) {
    state.bars = state.snapshot.bars;
    drawMaster();
  }
}

function connectWebSocket(tf) {
  if (state.ws) {
    try { state.ws.close(); } catch {}
  }
  const pill = document.getElementById("ws-status");
  try {
    const ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=paxgusdt@kline_${tf}/paxgusdt@depth20@100ms/paxgusdt@aggTrade`);
    state.ws = ws;
    ws.onopen = () => {
      pill.textContent = `WS: PAXG ${tf.toUpperCase()} LIVE`;
      pill.className = "pill pill-live";
    };
    ws.onmessage = (evt) => {
      if (state.paused) return;
      const msg = JSON.parse(evt.data);
      if (msg.stream?.includes("@kline_") && state.bars.length) {
        const k = msg.data.k;
        const v = parseFloat(k.v);
        const buyV = parseFloat(k.V);
        const sellV = Math.max(0, v - buyV);
        const bar = {
          t: k.t,
          o: parseFloat(k.o),
          h: parseFloat(k.h),
          l: parseFloat(k.l),
          c: parseFloat(k.c),
          v,
          buy_v: buyV,
          sell_v: sellV,
          delta: buyV - sellV,
        };
        const last = state.bars[state.bars.length - 1];
        if (last.t === bar.t) state.bars[state.bars.length - 1] = bar;
        else {
          state.bars.push(bar);
          if (state.panOffset > 0) state.panOffset += 1;
          if (state.bars.length > 250) state.bars.shift();
        }
        state.livePrice = bar.c;
      } else if (msg.stream?.includes("depth20")) {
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
      if (state.ws === ws) {
        pill.textContent = "RECONNECTING...";
        pill.className = "pill pill-warn";
        setTimeout(() => connectWebSocket(state.tf), 3000);
      }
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
  }
  await loadKlines(state.tf);
  connectWebSocket(state.tf);
}

// Timeframe switcher
document.querySelectorAll(".tf-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll(".tf-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tf = btn.getAttribute("data-tf");
    await loadKlines(tf);
    connectWebSocket(tf);
  });
});

const cv = document.getElementById("cv-master");
function applyZoom(factor) {
  const next = Math.round(state.visibleCount * factor);
  state.visibleCount = Math.max(12, Math.min(Math.max(120, state.bars.length), next === state.visibleCount ? (factor < 1 ? next - 2 : next + 2) : next));
  drawMaster();
}

cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  applyZoom(e.deltaY > 0 ? 1.14 : 0.86);
}, { passive: false });

cv.addEventListener("mousedown", (e) => {
  const r = cv.getBoundingClientRect();
  const relX = e.clientX - r.left;
  if (relX > r.width - 88) {
    state.scalingY = true;
    state.dragStartY = e.clientY;
    state.dragStartYScale = state.yScale;
  } else {
    state.dragging = true;
    state.dragStartX = e.clientX;
    state.dragStartPan = state.panOffset;
  }
});

cv.addEventListener("dblclick", (e) => {
  const r = cv.getBoundingClientRect();
  if (e.clientX - r.left > r.width - 88) {
    state.yScale = 1.0;
    drawMaster();
  }
});

window.addEventListener("mouseup", () => {
  state.dragging = false;
  state.scalingY = false;
});

cv.addEventListener("mousemove", (e) => {
  const r = cv.getBoundingClientRect();
  state.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
  if (state.scalingY) {
    const dy = e.clientY - state.dragStartY;
    state.yScale = Math.max(0.45, Math.min(3.0, state.dragStartYScale * Math.exp(dy * 0.006)));
  } else if (state.dragging) {
    const pxPerBar = Math.max(3, (r.width - 104) / state.visibleCount);
    const barShift = Math.round((e.clientX - state.dragStartX) / pxPerBar);
    state.panOffset = Math.max(0, state.dragStartPan + barShift);
  }
  drawMaster();
});
cv.addEventListener("mouseleave", () => {
  state.mouse = null;
  drawMaster();
});

document.getElementById("zoom-in-btn").addEventListener("click", () => applyZoom(0.78));
document.getElementById("zoom-out-btn").addEventListener("click", () => applyZoom(1.25));
document.getElementById("reset-view-btn").addEventListener("click", () => {
  state.visibleCount = 80;
  state.panOffset = 0;
  state.yScale = 1.0;
  drawMaster();
});

["gex", "vp", "heat", "whales", "cvd"].forEach((key) => {
  document.getElementById(`tog-${key}`).addEventListener("change", (e) => {
    state.layers[key] = e.target.checked;
    drawMaster();
  });
});

document.getElementById("tog-playbook").addEventListener("change", (e) => {
  state.layers.playbook = e.target.checked;
  document.getElementById("playbook-drawer").classList.toggle("hidden", !e.target.checked);
  drawMaster();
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
  drawMaster();
});

window.addEventListener("resize", drawMaster);
init();
