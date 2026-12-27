<div align="center">

![DarkAIs-Gold-OrderFlow — Institutional Gold Order-Flow & GEX Terminal](docs/gold-orderflow-hero.jpg)

# 🥇 DarkAIs-Gold-OrderFlow

### **6-Panel XAUUSD Order-Flow, Options GEX & Unified Master Execution Chart (€0/month Open-Source)**

[![🚀 OPEN MASTER CHART](https://img.shields.io/badge/🚀_MASTER_EXECUTION_CHART-OPEN_LIVE-fbbf24?style=for-the-badge)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/master.html)
[![📊 6-PANEL TERMINAL](https://img.shields.io/badge/📊_6--PANEL_TERMINAL-OPEN_LIVE-22d3ee?style=for-the-badge)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/)

[![Cost](https://img.shields.io/badge/Cost-%E2%82%AC0%2Fmonth-10b981?style=flat-square)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/)
[![UI](https://img.shields.io/badge/UI-EN_%26_%CE%95%CE%9B-38bdf8?style=flat-square)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/master.html)
[![Zero LLM](https://img.shields.io/badge/Playbook-100%25_Deterministic_(Zero_LLM)-a855f7?style=flat-square)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/master.html)
[![License](https://img.shields.io/badge/License-MIT-fbbf24?style=flat-square)](LICENSE)
[![YouTube](https://img.shields.io/badge/YouTube-@DarkAIsLabs-FF0000?style=flat-square&logo=youtube&logoColor=white)](https://www.youtube.com/@DarkAIsLabs)
[![X](https://img.shields.io/badge/X-@darkaislabs-000000?style=flat-square&logo=x&logoColor=white)](https://x.com/darkaislabs)
[![Instagram](https://img.shields.io/badge/Instagram-@darkaislabs-E4405F?style=flat-square&logo=instagram&logoColor=white)](https://www.instagram.com/darkaislabs/)

*If you find this useful, drop a **⭐ Star** on the repo — 100% open-source, zero paid subscriptions!*

</div>

---

## 🚀 Two Views: 6-Panel Terminal + Master Execution Chart

### 1. [Master Execution Chart (`master.html`)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/master.html)
A full-screen, distraction-free unified chart combining all 6 order-flow & options layers on top of live candlesticks:
* **Live Multi-Timeframe (`1m`, `5m`, `15m`, `1H`):** Real-time `PAXGUSDT` candlesticks & `@kline` WebSocket updates with **Zoom (wheel)** & **Pan (drag)**.
* **Basis-Aligned Options GEX:** `GLD` Options Chain **Call Wall**, **HVL (Zero-Gamma)** & **Put Support** mapped to live Gold prices.
* **Dynamic Volume Profile + `VPOC`:** Auto-computed over visible bars with translucent Volume-at-Price histogram.
* **Live L2 Heat Walls + Whale Bubbles:** Real-time `100ms` Bid/Ask liquidity walls and aggressive `$2K+`–`$25K+` whale prints.
* **True Tick CVD Sub-Pane:** Cumulative Volume Delta computed directly from taker-buy vs. taker-sell volume.
* **100% Deterministic Live Playbook (Zero LLM, EN/ΕΛ):**
  * **Gamma Regime (`Negative` vs. `Positive Gamma`):** `Spot` vs. `HVL`.
  * **5-Factor Confluence Score (`-5` to `+5`):** `Spot vs VWAP`, `Spot vs VPOC`, `CVD`, `L2 Book Bid/Ask %`, and `Whale Flow` — explicitly flags **MIXED / WAIT** when unaligned.
  * **Anomaly Detection:** Flags potential **Absorption** (heavy selling absorbed by bids) and **Distribution**.
  * **ATR(14) `1R` / `2R` Execution Levels:** Concrete `Stop-Loss` and `Target` levels per timeframe.

### 2. [6-Panel Institutional Grid (`index.html`)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/)

| Panel | Real Data Source (€0/mo) | What It Shows |
|---|---|---|
| **1. HEAT MAP** | Live `PAXGUSDT` `100ms` WebSocket (Binance Public L2) | Real-time Bid/Ask liquidity walls + Spread on 1:1 physical-gold-backed `PAXG` |
| **2. VOL PROFILE** | `GC=F` (COMEX Gold Futures `5m` via `yfinance`) | Volume-at-Price histogram, **POC**, **VAH**, and **VAL** |
| **3. DELTA (CVD)** | `GC=F` baseline + Live `PAXGUSDT` `@aggTrade` | Cumulative Buy vs. Sell Volume Delta + live `Buy% / Sell%` |
| **4. NET GAMMA EXP (GEX)** | `GLD` Options Chain (`yfinance`, Black-Scholes) | Dealer Net GEX (`$M / 1%`), **Call Wall**, **HVL** & **Put Support** mapped to `XAUUSD` |
| **5. BIG TRADES** | Live `PAXGUSDT` `@aggTrade` stream | Whale order bubbles + live tape (`$2K+` to `$25K+` filter) |
| **6. FOOTPRINT** | Live `PAXGUSDT` `@aggTrade` stream | Bid × Ask imbalance ladder highlighting `2.5:1+` aggression |

---

## 🔍 Transparency & Honest Limitations

* **Why `PAXGUSDT` + `GLD` + `GC=F`?** Spot **XAUUSD** is OTC (Over-The-Counter) with no single centralized order book. Instead of faking random ticks, this terminal combines real `GLD` Options GEX (`yfinance`), real `GC=F` COMEX Volume Profile (`yfinance`), and real-time `100ms` `PAXGUSDT` order-book depth & trades (Binance Public WebSocket).
* **Important Caveat:** `PAXGUSDT` tracks Spot Gold via arbitrage, but institutional COMEX `GC` futures carry significantly higher volume. Use this as a **structure, confluence & R:R tool** — not a crystal ball.

---

## 🛠️ Quick Start (Local Python Pipeline)

```bash
pip install -r requirements.txt
python pipeline/update_gold_flow.py
```

Updates `docs/data/gold_flow_snapshot.json` with fresh `GC=F` 5m bars, `GLD` Black-Scholes GEX, and Binance REST snapshots (automated every 4 hours on weekdays via GitHub Actions).

---

## 🌐 DarkAIs Labs Ecosystem

* **Opening Range Breakout & Prop Firm Simulator:** [DarkAIs-ORB-Lab](https://github.com/karidasd/DarkAIs-ORB-Lab)
* **76-Year Santa Rally & Anti-Rug Radar:** [DarkAIs-Santa-Radar](https://github.com/karidasd/DarkAIs-Santa-Radar)
* **Multi-Agent Market Intelligence:** [DarkAIs-Sense](https://github.com/karidasd/DarkAIs-Sense)

---

> **Disclaimer:** Strictly for educational and quantitative research purposes only. Nothing in this repository constitutes financial, investment, or trading advice.
