"""
DarkAIs-Gold-OrderFlow — Free (€0/mo) XAUUSD Order-Flow & GEX Data Pipeline.

Sources (100% real market data, zero fake random ticks):
  1. GLD Options Chain (via yfinance) -> Black-Scholes Net Gamma Exposure (GEX)
     mapped to XAUUSD prices (Call Wall, Put Wall, Zero-Gamma / HVL).
  2. GC=F (COMEX Gold Futures via yfinance) -> Intraday 5m Volume Profile (POC/VAH/VAL)
     and baseline OHLC bars.
  3. PAXGUSDT (Binance Public REST snapshot) -> Initial L2 order book depth & recent aggTrades
     (browser upgrades to live 100ms WebSocket stream when opened).
"""

from __future__ import annotations

import json
import math
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "docs" / "data" / "gold_flow_snapshot.json"


def norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def bs_gamma(S: float, K: float, T: float, r: float, sigma: float) -> float:
    if S <= 0 or K <= 0 or T <= 0 or sigma <= 0:
        return 0.0
    sqrt_t = math.sqrt(T)
    d1 = (math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrt_t)
    return norm_pdf(d1) / (S * sigma * sqrt_t)


def compute_gld_gex(xau_spot: float) -> dict[str, Any]:
    gld = yf.Ticker("GLD")
    hist = gld.history(period="5d", interval="1d")
    if hist.empty:
        raise RuntimeError("Failed to fetch GLD spot price from yfinance")
    gld_spot = float(hist["Close"].iloc[-1])
    ratio = xau_spot / gld_spot

    expirations = list(gld.options[:4])
    now = datetime.now(timezone.utc)
    r = 0.043
    strike_gex: dict[float, float] = {}

    for exp in expirations:
        try:
            exp_dt = datetime.strptime(exp, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            T = max((exp_dt - now).total_seconds() / (365.0 * 86400.0), 1.0 / 365.0)
            chain = gld.option_chain(exp)
            for df, sign in ((chain.calls, 1.0), (chain.puts, -1.0)):
                for _, row in df.iterrows():
                    K = float(row.get("strike", 0) or 0)
                    oi = float(row.get("openInterest", 0) or 0)
                    iv = float(row.get("impliedVolatility", 0) or 0)
                    if oi <= 0 or iv <= 0.01 or iv > 3.0 or K <= 0:
                        continue
                    gamma = bs_gamma(gld_spot, K, T, r, iv)
                    # Standard dealer GEX convention ($M per 1% spot move)
                    gex_m = sign * oi * gamma * 100.0 * (gld_spot * gld_spot) * 0.01 / 1e6
                    strike_gex[K] = strike_gex.get(K, 0.0) + gex_m
        except Exception:
            continue

    if not strike_gex:
        raise RuntimeError("No valid GLD options strikes returned")

    # Filter around +/-12% of GLD spot for clean display
    strikes_sorted = sorted(k for k in strike_gex if gld_spot * 0.88 <= k <= gld_spot * 1.12)
    profile = []
    cum = 0.0
    hvl_xau = xau_spot
    prev_cum = None
    prev_xau = None
    call_wall = {"xau_price": xau_spot, "gex_m": -1e9}
    put_wall = {"xau_price": xau_spot, "gex_m": 1e9}

    for k in strikes_sorted:
        val = round(strike_gex[k], 3)
        xau_p = round(k * ratio, 2)
        profile.append({"gld_strike": k, "xau_price": xau_p, "net_gex_m": val})
        if val > call_wall["gex_m"]:
            call_wall = {"xau_price": xau_p, "gex_m": val}
        if val < put_wall["gex_m"]:
            put_wall = {"xau_price": xau_p, "gex_m": val}
        cum += val
        if prev_cum is not None and ((prev_cum < 0 <= cum) or (prev_cum > 0 >= cum)):
            hvl_xau = round((prev_xau + xau_p) / 2.0, 2)
        prev_cum = cum
        prev_xau = xau_p

    return {
        "source": "GLD Options Chain (yfinance, Black-Scholes)",
        "gld_spot": round(gld_spot, 2),
        "xau_per_gld_ratio": round(ratio, 4),
        "expirations_used": expirations,
        "call_wall_xau": call_wall["xau_price"],
        "put_wall_xau": put_wall["gex_price"] if "gex_price" in put_wall else put_wall["xau_price"],
        "hvl_xau": hvl_xau,
        "net_gex_total_m": round(sum(p["net_gex_m"] for p in profile), 2),
        "profile": profile,
    }


def compute_comex_gold_profile() -> tuple[float, list[dict[str, Any]], dict[str, Any]]:
    gc = yf.Ticker("GC=F")
    df = gc.history(period="5d", interval="5m")
    if df.empty:
        raise RuntimeError("Failed to fetch GC=F 5m bars from yfinance")

    bars = []
    cum_delta = 0.0
    low_all = float(df["Low"].min())
    high_all = float(df["High"].max())

    for ts, row in df.tail(140).iterrows():
        o = float(row["Open"])
        h = float(row["High"])
        l = float(row["Low"])
        c = float(row["Close"])
        v = float(row["Volume"] or 0)
        rng = max(h - l, 0.01)
        buy_ratio = max(0.0, min(1.0, (c - l) / rng))
        buy_v = v * buy_ratio
        sell_v = v * (1.0 - buy_ratio)
        delta = buy_v - sell_v
        cum_delta += delta
        bars.append(
            {
                "t": int(ts.timestamp() * 1000),
                "o": round(o, 2),
                "h": round(h, 2),
                "l": round(l, 2),
                "c": round(c, 2),
                "v": round(v, 1),
                "buy_v": round(buy_v, 1),
                "sell_v": round(sell_v, 1),
                "delta": round(delta, 1),
                "cum_delta": round(cum_delta, 1),
            }
        )

    # 30-bin Volume Profile across recent bars
    n_bins = 30
    span = max(high_all - low_all, 1.0)
    step = span / n_bins
    bins = [{"price": round(low_all + (i + 0.5) * step, 2), "buy_v": 0.0, "sell_v": 0.0, "total_v": 0.0} for i in range(n_bins)]

    for b in bars:
        idx = int((b["c"] - low_all) / step)
        idx = max(0, min(n_bins - 1, idx))
        bins[idx]["buy_v"] += b["buy_v"]
        bins[idx]["sell_v"] += b["sell_v"]
        bins[idx]["total_v"] += b["v"]

    poc_bin = max(bins, key=lambda x: x["total_v"])
    total_vol = sum(b["total_v"] for b in bins) or 1.0
    # 70% Value Area around POC
    poc_idx = bins.index(poc_bin)
    va_vol = poc_bin["total_v"]
    lo_idx = hi_idx = poc_idx
    while va_vol / total_vol < 0.70 and (lo_idx > 0 or hi_idx < n_bins - 1):
        left_v = bins[lo_idx - 1]["total_v"] if lo_idx > 0 else -1.0
        right_v = bins[hi_idx + 1]["total_v"] if hi_idx < n_bins - 1 else -1.0
        if right_v >= left_v and hi_idx < n_bins - 1:
            hi_idx += 1
            va_vol += bins[hi_idx]["total_v"]
        elif lo_idx > 0:
            lo_idx -= 1
            va_vol += bins[lo_idx]["total_v"]
        else:
            break

    vp = {
        "source": "GC=F (COMEX Gold Futures 5m via yfinance)",
        "poc": poc_bin["price"],
        "vah": bins[hi_idx]["price"],
        "val": bins[lo_idx]["price"],
        "bins": [
            {
                "price": b["price"],
                "buy_v": round(b["buy_v"], 1),
                "sell_v": round(b["sell_v"], 1),
                "total_v": round(b["total_v"], 1),
            }
            for b in bins
        ],
    }
    latest_price = bars[-1]["c"]
    return latest_price, bars, vp


def fetch_paxg_rest_snapshot() -> dict[str, Any]:
    out: dict[str, Any] = {"available": False, "bids": [], "asks": [], "trades": []}
    try:
        req = urllib.request.Request(
            "https://api.binance.com/api/v3/depth?symbol=PAXGUSDT&limit=25",
            headers={"User-Agent": "DarkAIs-Gold-OrderFlow/1.0"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            depth = json.loads(resp.read().decode("utf-8"))
        out["bids"] = [[float(p), float(q)] for p, q in depth.get("bids", [])[:20]]
        out["asks"] = [[float(p), float(q)] for p, q in depth.get("asks", [])[:20]]

        req_t = urllib.request.Request(
            "https://api.binance.com/api/v3/aggTrades?symbol=PAXGUSDT&limit=80",
            headers={"User-Agent": "DarkAIs-Gold-OrderFlow/1.0"},
        )
        with urllib.request.urlopen(req_t, timeout=8) as resp:
            trades = json.loads(resp.read().decode("utf-8"))
        out["trades"] = [
            {
                "t": int(tr["T"]),
                "p": float(tr["p"]),
                "q": float(tr["q"]),
                "usd": round(float(tr["p"]) * float(tr["q"]), 2),
                "side": "sell" if tr["m"] else "buy",
            }
            for tr in trades
        ]
        out["available"] = True
    except Exception:
        pass
    return out


def main() -> None:
    xau_spot, bars, vp = compute_comex_gold_profile()
    gex = compute_gld_gex(xau_spot)
    paxg_snap = fetch_paxg_rest_snapshot()

    payload = {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "symbol": "XAUUSD",
        "xau_spot_ref": xau_spot,
        "gex": gex,
        "volume_profile": vp,
        "bars": bars,
        "paxg_snapshot": paxg_snap,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {OUT_PATH} | XAU ref={xau_spot} | CallWall={gex['call_wall_xau']} | HVL={gex['hvl_xau']} | PutWall={gex['put_wall_xau']}")


if __name__ == "__main__":
    main()
