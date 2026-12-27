<div align="center">

# DarkAIs-Gold-OrderFlow

### **6-Panel XAUUSD Order-Flow & Options GEX Terminal (€0/month Open-Source)**

[![Live Terminal](https://img.shields.io/badge/Live%20Terminal-GitHub%20Pages-fbbf24?style=for-the-badge)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/)
[![Cost](https://img.shields.io/badge/Cost-%E2%82%AC0%2Fmonth-10b981?style=flat-square)](https://karidasd.github.io/DarkAIs-Gold-OrderFlow/)
[![License](https://img.shields.io/badge/License-MIT-38bdf8?style=flat-square)](LICENSE)
[![YouTube](https://img.shields.io/badge/YouTube-@DarkAIsLabs-FF0000?style=flat-square&logo=youtube&logoColor=white)](https://www.youtube.com/@DarkAIsLabs)
[![X](https://img.shields.io/badge/X-@darkaislabs-000000?style=flat-square&logo=x&logoColor=white)](https://x.com/darkaislabs)
[![Instagram](https://img.shields.io/badge/Instagram-@darkaislabs-E4405F?style=flat-square&logo=instagram&logoColor=white)](https://www.instagram.com/darkaislabs/)

</div>

---

## Why This Exists (No \$200/mo Terminal Required)

Spot **XAUUSD** is OTC (Over-The-Counter) — there is no single centralized Forex order book. Instead of faking random order-flow ticks, **DarkAIs-Gold-OrderFlow** combines **three real, €0/month institutional data sources** mapped cleanly to Gold (`XAUUSD`) prices:

| Panel | Real Data Source (€0/mo) | What It Shows |
|---|---|---|
| **1. HEAT MAP** | Live `PAXGUSDT` 100ms WebSocket (Binance Public L2 Depth) | Real-time Bid/Ask liquidity walls on 1:1 physical-gold-backed `PAXG` |
| **2. VOL PROFILE** | `GC=F` (COMEX Gold Futures `5m` via `yfinance`) | Volume-at-Price histogram, **POC**, **VAH**, and **VAL** |
| **3. DELTA (CVD)** | `GC=F` baseline + Live `PAXGUSDT` `@aggTrade` stream | Cumulative Buy vs. Sell Volume Delta |
| **4. NET GAMMA EXP (GEX)** | `GLD` Options Chain (`yfinance`, Black-Scholes) | Dealer Net GEX (`$M / 1%`), **Call Wall**, **HVL (Zero-Gamma)** & **Put Support** mapped to `XAUUSD` |
| **5. BIG TRADES** | Live `PAXGUSDT` `@aggTrade` stream | Whale order bubbles + live tape (`$2K+` to `$25K+` filter) |
| **6. FOOTPRINT** | Live `PAXGUSDT` `@aggTrade` stream | Bid × Ask imbalance ladder highlighting 2.5:1+ aggression |

---

## Quick Start (Local Python Pipeline)

```bash
pip install -r requirements.txt
python pipeline/update_gold_flow.py
```

This regenerates `docs/data/gold_flow_snapshot.json` using live `yfinance` (`GC=F` + `GLD` options) and Binance REST snapshots.

---

> **Disclaimer:** Strictly for educational and quantitative research purposes only. Nothing in this repository constitutes financial, investment, or trading advice.
