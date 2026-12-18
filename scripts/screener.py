"""
Daily NSE stock screener (free data from Yahoo Finance via yfinance).

Modes:
  premarket  -> run ~8:30 AM IST. Scans yesterday's daily candles, picks top setups.
  openmarket -> run ~9:35 AM IST. Opening Range Breakout (first 15 min) on 5-min candles.
  eod        -> run ~3:45 PM IST. Updates the track record (target / SL hit).

Usage:
  python scripts/screener.py premarket
  python scripts/screener.py openmarket
  python scripts/screener.py eod
  add --demo to run on generated sample data (no internet needed).

This is a rules-based, educational screener. Not investment advice.
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
DATA.mkdir(parents=True, exist_ok=True)
IST = timezone(timedelta(hours=5, minutes=30))
MAX_PICKS = 15
MAX_ORB = 10

DEMO = "--demo" in sys.argv


# ----------------------------------------------------------------- helpers
def now_ist():
    return datetime.now(IST)


def load_holidays():
    """NSE holidays, shared with the app (public/holidays.js)."""
    txt = (ROOT / "public" / "holidays.js").read_text(encoding="utf-8")
    return json.loads(txt[txt.index("{"):txt.rindex("}") + 1])


HOLIDAYS = load_holidays()


def is_trading_day(d):
    return d.weekday() < 5 and d.strftime("%Y-%m-%d") not in HOLIDAYS


def next_trading_day(d):
    d += timedelta(days=1)
    while not is_trading_day(d):
        d += timedelta(days=1)
    return d


def load_symbols():
    lines = (ROOT / "scripts" / "stocks.txt").read_text().splitlines()
    return [s.strip().upper() for s in lines if s.strip() and not s.startswith("#")]


def rnd(x, step=0.05):
    """Round to NSE tick size (0.05)."""
    return round(round(x / step) * step, 2)


def write_json(name, obj):
    (DATA / name).write_text(json.dumps(obj, indent=1, ensure_ascii=False))
    print(f"wrote {name}")


def read_json(name, default):
    p = DATA / name
    if p.exists():
        try:
            return json.loads(p.read_text())
        except Exception:
            pass
    return default


# ----------------------------------------------------------------- data
def demo_daily(symbols, days=120):
    rng = np.random.default_rng(int(now_ist().strftime("%Y%m%d")))
    out = {}
    idx = pd.bdate_range(end=now_ist().date() - timedelta(days=1), periods=days)
    for s in symbols:
        base = rng.uniform(100, 3000)
        drift = rng.normal(0.0008, 0.001)
        rets = rng.normal(drift, 0.017, days)
        close = base * np.exp(np.cumsum(rets))
        opn = close * (1 + rng.normal(0, 0.006, days))
        high = np.maximum(opn, close) * (1 + abs(rng.normal(0, 0.008, days)))
        low = np.minimum(opn, close) * (1 - abs(rng.normal(0, 0.008, days)))
        vol = rng.integers(5e5, 5e6, days).astype(float)
        vol[-1] *= rng.uniform(0.8, 3)
        out[s] = pd.DataFrame({"Open": opn, "High": high, "Low": low, "Close": close, "Volume": vol}, index=idx)
    return out


def demo_intraday(symbols, daily):
    rng = np.random.default_rng(7)
    out = {}
    day = now_ist().date()
    idx = pd.date_range(f"{day} 09:15", periods=5, freq="5min", tz=IST)
    for s in symbols:
        pc = daily[s]["Close"].iloc[-1]
        c = pc * np.exp(np.cumsum(rng.normal(0.001, 0.004, 5)))
        o = np.r_[pc * (1 + rng.normal(0, 0.004)), c[:-1]]
        h = np.maximum(o, c) * 1.002
        l = np.minimum(o, c) * 0.998
        out[s] = pd.DataFrame({"Open": o, "High": h, "Low": l, "Close": c, "Volume": rng.integers(1e4, 2e5, 5)}, index=idx)
    return out


def _split(raw, symbols):
    out = {}
    for s in symbols:
        t = f"{s}.NS"
        try:
            df = raw[t] if isinstance(raw.columns, pd.MultiIndex) else raw
            df = df.dropna(subset=["Close"])
            if len(df):
                out[s] = df
        except Exception:
            pass
    return out


def fetch_daily(symbols):
    if DEMO:
        return demo_daily(symbols)
    import yfinance as yf
    raw = yf.download([f"{s}.NS" for s in symbols], period="9mo", interval="1d",
                      group_by="ticker", auto_adjust=False, progress=False, threads=True)
    return _split(raw, symbols)


def fetch_intraday(symbols, daily=None, period="1d"):
    if DEMO:
        return demo_intraday(symbols, daily) if daily is not None else {}
    import yfinance as yf
    raw = yf.download([f"{s}.NS" for s in symbols], period=period, interval="5m",
                      group_by="ticker", auto_adjust=False, progress=False, threads=True)
    out = _split(raw, symbols)
    for s, df in out.items():
        if df.index.tz is None:
            df.index = df.index.tz_localize("UTC")
        out[s] = df.tz_convert(IST)
    return out


# ----------------------------------------------------------------- indicators
def add_indicators(df):
    df = df.copy()
    c, h, l = df["Close"], df["High"], df["Low"]
    df["EMA20"] = c.ewm(span=20, adjust=False).mean()
    df["EMA50"] = c.ewm(span=50, adjust=False).mean()
    d = c.diff()
    gain = d.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    loss = (-d.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
    df["RSI"] = 100 - 100 / (1 + gain / loss.replace(0, np.nan))
    tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
    df["ATR"] = tr.ewm(alpha=1 / 14, adjust=False).mean()
    df["VOL20"] = df["Volume"].rolling(20).mean()
    df["HH20"] = h.rolling(20).max().shift(1)       # previous 20-day high
    df["RANGE"] = h - l
    df["NR7"] = df["RANGE"] == df["RANGE"].rolling(7).min()
    return df


# ----------------------------------------------------------------- premarket
SETUPS = {
    "breakout": dict(label="20-Day Breakout", tf="Swing · 3–10 days", hold_days=10, sl_atr=1.2, t1=2, t2=3),
    "momentum": dict(label="Momentum", tf="BTST · 1–3 days", hold_days=3, sl_atr=1.0, t1=1.5, t2=2.5),
    "pullback": dict(label="EMA Pullback", tf="Swing · 5–10 days", hold_days=10, sl_atr=1.3, t1=2, t2=3),
    "nr7": dict(label="NR7 Squeeze", tf="Intraday", hold_days=0, sl_atr=0.6, t1=1, t2=2),
}


def evaluate(sym, df):
    if len(df) < 60:
        return None
    df = add_indicators(df)
    r = df.iloc[-1]
    if any(pd.isna(r[k]) for k in ["EMA20", "EMA50", "RSI", "ATR", "VOL20", "HH20"]):
        return None
    if r["Close"] < 50 or r["VOL20"] * r["Close"] < 5e7:   # skip penny / illiquid (< ₹5 Cr/day)
        return None

    vr = r["Volume"] / r["VOL20"]
    pos = (r["Close"] - r["Low"]) / max(r["RANGE"], 1e-9)   # close position in day's range
    trend = r["Close"] > r["EMA20"] > r["EMA50"]
    reasons, setup, score = [], None, 0.0

    if r["Close"] > r["HH20"] and vr >= 1.5 and r["Close"] > r["EMA20"]:
        setup = "breakout"
        score = 60 + min(vr, 4) * 6 + (10 if trend else 0) + pos * 10
        reasons = [f"Closed above 20-day high ₹{r['HH20']:.2f}", f"Volume {vr:.1f}× average"]
    elif trend and 55 <= r["RSI"] <= 70 and pos >= 0.7:
        setup = "momentum"
        score = 50 + (r["RSI"] - 55) + min(vr, 3) * 5 + pos * 10
        reasons = ["Price above 20 & 50 EMA", f"RSI {r['RSI']:.0f} – strong", "Closed near day's high"]
    elif r["Close"] > r["EMA50"] and r["Low"] <= r["EMA20"] * 1.01 and r["Close"] > r["EMA20"] and 40 <= r["RSI"] <= 58 and r["EMA20"] > r["EMA50"]:
        setup = "pullback"
        score = 45 + pos * 15 + (58 - r["RSI"]) * 0.5 + min(vr, 2) * 4
        reasons = ["Uptrend intact (20 EMA > 50 EMA)", "Bounced from 20 EMA support", f"RSI {r['RSI']:.0f} – room to run"]
    elif bool(r["NR7"]) and trend and r["RSI"] >= 50:
        setup = "nr7"
        score = 42 + (r["RSI"] - 50) * 0.6 + pos * 10
        reasons = ["Narrowest range in 7 days (squeeze)", "Trend is up", "Watch for break above yesterday's high"]
    if not setup:
        return None

    cfg = SETUPS[setup]
    atr = float(r["ATR"])
    entry = rnd(r["High"] * 1.001)                  # buy above yesterday's high
    sl = rnd(entry - cfg["sl_atr"] * atr)
    if setup in ("pullback", "breakout"):          # use chart support if it gives a tighter stop
        support = rnd(min(r["Low"], r["EMA20"]) - 0.1 * atr)
        if support < entry:
            sl = max(sl, support)
    risk = entry - sl
    if risk <= 0:
        return None
    t1, t2 = rnd(entry + cfg["t1"] * risk), rnd(entry + cfg["t2"] * risk)
    closes = [round(float(x), 2) for x in df["Close"].iloc[-30:]]
    return {
        "symbol": sym,
        "setup": setup,
        "setupLabel": cfg["label"],
        "timeframe": cfg["tf"],
        "holdDays": cfg["hold_days"],
        "score": int(max(1, min(99, round(score)))),
        "prevClose": round(float(r["Close"]), 2),
        "changePct": round(float((r["Close"] / df["Close"].iloc[-2] - 1) * 100), 2),
        "entry": entry, "sl": sl, "t1": t1, "t2": t2,
        "riskPct": round(risk / entry * 100, 2),
        "rr": f"1:{cfg['t1']:g} / 1:{cfg['t2']:g}",
        "rsi": round(float(r["RSI"]), 1),
        "volRatio": round(float(vr), 2),
        "reasons": reasons,
        "spark": closes,
    }


def market_mood(daily):
    up = sum(1 for d in daily.values() if len(d) > 1 and d["Close"].iloc[-1] > d["Close"].iloc[-2])
    above = sum(1 for d in daily.values() if len(d) > 50 and d["Close"].iloc[-1] > d["Close"].ewm(span=50).mean().iloc[-1])
    n = max(len(daily), 1)
    pct = above / n * 100
    mood = "Bullish" if pct >= 60 else "Bearish" if pct <= 40 else "Neutral"
    return {"advancers": up, "decliners": n - up, "above50ema": round(pct), "mood": mood}


def run_premarket():
    syms = load_symbols()
    daily = fetch_daily(syms)
    print(f"fetched {len(daily)}/{len(syms)} symbols")
    now = now_ist()
    after_close = now.hour * 60 + now.minute >= 15 * 60 + 30
    trading = is_trading_day(now.date())
    if not after_close or not trading:   # use completed candles only: drop today's live/partial bar
        daily = {s: d.iloc[:-1] if len(d) and d.index[-1].date() == now.date() else d for s, d in daily.items()}
    trade_date = next_trading_day(now.date()) if after_close or not trading else now.date()
    picks = [p for s, d in daily.items() if (p := evaluate(s, d))]
    picks.sort(key=lambda p: p["score"], reverse=True)
    picks = picks[:MAX_PICKS]
    last_bar = max(d.index[-1] for d in daily.values()).strftime("%Y-%m-%d") if daily else None
    out = {
        "generatedAt": now_ist().isoformat(timespec="minutes"),
        "basedOn": last_bar,
        "tradeDate": trade_date.strftime("%Y-%m-%d"),
        "scanned": len(daily),
        "market": market_mood(daily),
        "picks": picks,
        "demo": DEMO,
    }
    write_json("premarket.json", out)
    add_to_history(picks, out["tradeDate"], "premarket")


# ----------------------------------------------------------------- openmarket (ORB)
def run_openmarket():
    syms = load_symbols()
    daily = fetch_daily(syms)
    intra = fetch_intraday(list(daily.keys()), daily)
    today = now_ist().date()
    picks = []
    for s, df in intra.items():
        df = df[df.index.date == today]
        orng = df.between_time("09:15", "09:29")
        if len(orng) < 3 or s not in daily:
            continue
        d = add_indicators(daily[s])
        if d.index[-1].date() == today:     # drop today's partial daily bar
            d = d.iloc[:-1]
        r = d.iloc[-1]
        orh, orl = float(orng["High"].max()), float(orng["Low"].min())
        ltp = float(df["Close"].iloc[-1])
        atr = float(r["ATR"])
        gap = (orng["Open"].iloc[0] / r["Close"] - 1) * 100
        if not (ltp > orh and ltp > r["Close"] and r["Close"] > r["EMA20"]):
            continue
        if orh - orl > 1.0 * atr or abs(gap) > 3:   # range too wide or big gap -> skip
            continue
        entry = rnd(orh * 1.0005)
        sl = rnd(max(orl, entry - 0.7 * atr))
        risk = entry - sl
        if risk <= 0:
            continue
        ovr = orng["Volume"].sum() / max(r["VOL20"], 1) * 25   # 15-min vol vs avg pace
        score = 50 + min(ovr, 4) * 8 + (10 if r["Close"] > r["EMA50"] else 0) + max(0, 5 - abs(gap) * 2)
        picks.append({
            "symbol": s, "setup": "orb", "setupLabel": "Opening Range Breakout", "timeframe": "Intraday · exit by 3:15 PM",
            "holdDays": 0, "score": int(min(99, round(score))), "prevClose": round(float(r["Close"]), 2),
            "ltp": round(ltp, 2), "changePct": round((ltp / r["Close"] - 1) * 100, 2),
            "entry": entry, "sl": sl, "t1": rnd(entry + 1.5 * risk), "t2": rnd(entry + 2.5 * risk),
            "riskPct": round(risk / entry * 100, 2), "rr": "1:1.5 / 1:2.5",
            "rsi": round(float(r["RSI"]), 1), "volRatio": round(float(ovr), 2),
            "reasons": [f"Broke 15-min high ₹{orh:.2f}", f"Opening range ₹{orl:.2f} – ₹{orh:.2f}",
                        f"Gap {gap:+.1f}%", "Above 20 EMA on daily"],
            "spark": [round(float(x), 2) for x in df["Close"]],
        })
    picks.sort(key=lambda p: p["score"], reverse=True)
    picks = picks[:MAX_ORB]
    out = {"generatedAt": now_ist().isoformat(timespec="minutes"), "tradeDate": str(today),
           "scanned": len(intra), "picks": picks, "demo": DEMO}
    if not intra and not DEMO:
        out["note"] = "Market closed or no intraday data today."
    write_json("openmarket.json", out)
    add_to_history(picks, str(today), "openmarket")


# ----------------------------------------------------------------- track record
def add_to_history(picks, trade_date, source):
    hist = read_json("history.json", {"trades": []})
    keys = {(t["date"], t["symbol"], t["source"]) for t in hist["trades"]}
    for p in picks:
        k = (trade_date, p["symbol"], source)
        if k in keys:
            continue
        hist["trades"].append({
            "date": trade_date, "symbol": p["symbol"], "source": source, "setup": p["setupLabel"],
            "holdDays": p["holdDays"], "entry": p["entry"], "sl": p["sl"], "t1": p["t1"], "t2": p["t2"],
            "status": "pending", "triggered": False, "daysOpen": 0, "pnlPct": None,
            "from": now_ist().strftime("%H:%M") if source == "openmarket" else "09:15",
        })
    hist["trades"] = hist["trades"][-600:]
    write_json("history.json", summarize(hist))


def summarize(hist):
    closed = [t for t in hist["trades"] if t["status"] in ("target1", "target2", "sl", "expired")]
    wins = [t for t in closed if t["status"] in ("target1", "target2") or (t["status"] == "expired" and (t["pnlPct"] or 0) > 0)]
    hist["summary"] = {
        "total": len(hist["trades"]), "closed": len(closed), "wins": len(wins),
        "winRate": round(len(wins) / len(closed) * 100) if closed else None,
        "avgPnl": round(sum(t["pnlPct"] or 0 for t in closed) / len(closed), 2) if closed else None,
        "updatedAt": now_ist().isoformat(timespec="minutes"),
    }
    return hist


def when(ts, intraday):
    """Candle time as text: '2026-12-16 09:35' for 5-min candles, '2026-12-16' for daily ones."""
    return ts.strftime("%Y-%m-%d %H:%M" if intraday else "%Y-%m-%d")


def walk_bars(bars, t, trig, times=None, intraday=False):
    """Replay candles in time order. Returns (trig, result, last_close).
    result is (status, exit_price) when SL/target is hit, else None.
    Within one candle the stop loss is checked first (conservative).
    `times` (a dict) gets "buy" = entry candle, "sell" = exit candle, "last" = last candle seen."""
    last = None
    times = {} if times is None else times
    for ts, b in bars.iterrows():
        entry_bar = False
        if trig:
            times["last"] = when(ts, intraday)
        if not trig:
            if b["High"] < t["entry"]:
                continue
            trig, entry_bar = True, True
            times["buy"] = times["last"] = when(ts, intraday)
        # on the candle that triggers the entry, a low reached while the price was still
        # climbing up to the entry doesn't count: only a close below the SL does
        sl_hit = (b["Close"] <= t["sl"]) if (entry_bar and b["Open"] < t["entry"]) else (b["Low"] <= t["sl"])
        res = ("sl", t["sl"]) if sl_hit else ("target2", t["t2"]) if b["High"] >= t["t2"] else ("target1", t["t1"]) if b["High"] >= t["t1"] else None
        if res:
            times["sell"] = when(ts, intraday)
            return trig, res, b["Close"]
        last = b["Close"]
    return trig, None, last


def evaluate_trade(t, daily_df, intra_df=None):
    """Update one tracked trade from daily candles, using 5-min candles when available
    so the order of events inside a day is respected (entry before SL/target)."""
    days = daily_df[daily_df.index.strftime("%Y-%m-%d") >= t["date"]]
    if t["source"] == "openmarket":
        days = days.iloc[:1]
    status, trig, pnl, n = "pending", False, None, 0
    times = {}
    trigger_window = 0 if t["holdDays"] == 0 else 1     # swing/BTST may trigger next day too
    for i, (ts, drow) in enumerate(days.iterrows()):
        n = i + 1
        day = ts.strftime("%Y-%m-%d")
        bars, from_intra = None, False
        if intra_df is not None and len(intra_df):
            bars = intra_df[intra_df.index.strftime("%Y-%m-%d") == day]
            if i == 0:
                bars = bars[bars.index.strftime("%H:%M") >= t.get("from", "09:15")]
            if not len(bars):
                bars = None
            else:
                from_intra = True
        if bars is None:
            bars = days.iloc[i:i + 1]
            if i == 0 and t["source"] == "openmarket":
                # no intraday data: the daily low may come from before the signal, so
                # only trust a stop loss if the close is also below it
                b = drow
                trig = trig or b["High"] >= t["entry"]
                if trig:
                    times["buy"] = times["sell"] = day
                    if b["High"] >= t["t2"]:
                        status, pnl = "target2", (t["t2"] / t["entry"] - 1) * 100
                    elif b["High"] >= t["t1"]:
                        status, pnl = "target1", (t["t1"] / t["entry"] - 1) * 100
                    elif b["Close"] <= t["sl"]:
                        status, pnl = "sl", (t["sl"] / t["entry"] - 1) * 100
                    else:
                        status, pnl = "expired", (b["Close"] / t["entry"] - 1) * 100
                else:
                    status = "not_triggered"
                break
        trig, res, last = walk_bars(bars, t, trig, times, intraday=from_intra)
        if res:
            status, pnl = res[0], (res[1] / t["entry"] - 1) * 100
            break
        if not trig:
            if i >= trigger_window:
                status = "not_triggered"
                break
            continue
        status, pnl = "open", ((last if last is not None else drow["Close"]) / t["entry"] - 1) * 100
        if i >= t["holdDays"]:
            status = "expired"
            times["sell"] = times.get("last", day)
            break
    t["status"], t["triggered"], t["daysOpen"] = status, bool(trig), n
    # when the trade was bought and sold (None while waiting / still open)
    t["boughtAt"] = times.get("buy") if trig else None
    t["soldAt"] = times.get("sell") if status in ("sl", "target1", "target2", "expired") and trig else None
    t["pnlPct"] = round(float(pnl), 2) if pnl is not None else None
    return t


def run_eod():
    hist = read_json("history.json", {"trades": []})
    open_trades = [t for t in hist["trades"] if t["status"] in ("pending", "open")]
    if not open_trades:
        print("nothing to update")
        return
    syms = sorted({t["symbol"] for t in open_trades})
    daily = fetch_daily(syms)
    try:
        intra = fetch_intraday(syms, None, period="1mo")
    except Exception as e:
        print("intraday fetch failed, using daily candles only:", e)
        intra = {}
    for t in open_trades:
        df = daily.get(t["symbol"])
        if df is None or not len(df):
            continue
        if df.index[-1].date() == now_ist().date() and now_ist().hour * 60 + now_ist().minute < 15 * 60 + 30:
            df = df.iloc[:-1]                      # never judge on an unfinished day
        evaluate_trade(t, df, intra.get(t["symbol"]))
    write_json("history.json", summarize(hist))


def run_backfill_times():
    """One-off: add buy/sell times to closed trades recorded before times were saved.
    Only the times are copied, and only when replaying gives the same result as stored."""
    hist = read_json("history.json", {"trades": []})
    todo = [t for t in hist["trades"] if t.get("triggered") and t["status"] not in ("pending", "open") and "boughtAt" not in t]
    if not todo:
        print("backfill: nothing to do")
        return
    syms = sorted({t["symbol"] for t in todo})
    daily = fetch_daily(syms)
    try:
        intra = fetch_intraday(syms, None, period="1mo")
    except Exception as e:
        print("intraday fetch failed, using daily candles only:", e)
        intra = {}
    done = 0
    for t in todo:
        df = daily.get(t["symbol"])
        if df is None or not len(df):
            continue
        copy = evaluate_trade(dict(t), df, intra.get(t["symbol"]))
        if copy["status"] == t["status"] and copy["pnlPct"] == t["pnlPct"]:
            t["boughtAt"], t["soldAt"] = copy["boughtAt"], copy["soldAt"]
            done += 1
    print(f"backfill: added times to {done}/{len(todo)} trades")
    write_json("history.json", summarize(hist))


def run_auto():
    """Pick the right job for the current IST time, so late, missed or extra runs are safe."""
    now = now_ist()
    m = now.hour * 60 + now.minute
    if not is_trading_day(now.date()) or m >= 15 * 60 + 30:
        print("auto: after close / market holiday -> track record + next day's picks")
        run_eod()
        run_premarket()
    elif m < 9 * 60 + 15:
        print("auto: before open -> pre-market picks")
        run_premarket()
    elif m <= 11 * 60 + 30:
        print("auto: morning session -> opening range breakout picks")
        run_openmarket()
    else:
        print("auto: mid-day -> nothing to do (picks and live prices already running)")


if __name__ == "__main__":
    mode = next((a for a in sys.argv[1:] if not a.startswith("--")), "auto")
    {"premarket": run_premarket, "openmarket": run_openmarket, "eod": run_eod, "auto": run_auto,
     "backfill": run_backfill_times}[mode]()
