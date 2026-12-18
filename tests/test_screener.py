"""Tests for scripts/screener.py — run with:  python -m pytest -q tests"""
import importlib.util
import sys
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("screener", ROOT / "scripts" / "screener.py")
sc = importlib.util.module_from_spec(spec)
sys.argv = ["screener.py"]
spec.loader.exec_module(sc)
IST = sc.IST


def daily(rows, start="2026-12-07"):
    idx = pd.bdate_range(start=start, periods=len(rows))
    return pd.DataFrame(rows, columns=["Open", "High", "Low", "Close"], index=idx).assign(Volume=1e6)


def intra(day, rows, start="09:15"):
    idx = pd.date_range(f"{day} {start}", periods=len(rows), freq="5min", tz=IST)
    return pd.DataFrame(rows, columns=["Open", "High", "Low", "Close"], index=idx).assign(Volume=1e4)


def trade(**kw):
    t = dict(date="2026-12-07", symbol="X", source="premarket", setup="s", holdDays=10,
             entry=100.0, sl=95.0, t1=110.0, t2=115.0, status="pending", triggered=False,
             daysOpen=0, pnlPct=None, **{"from": "09:15"})
    t.update(kw)
    return t


# ---------------------------------------------------------------- track record
def test_orb_low_before_signal_is_not_sl():
    """Opening-range low happens BEFORE the breakout — must not count as stop loss."""
    t = trade(source="openmarket", holdDays=0, entry=100, sl=98, t1=103, t2=105, **{"from": "09:30"})
    d = daily([[99, 104, 97.5, 103.5]])
    i = intra("2026-12-07", [[99, 99.5, 97.5, 99], [99, 99.8, 98.5, 99.6], [99.6, 99.9, 99, 99.8],   # 9:15-9:25 range
                             [99.8, 100.5, 99.7, 100.4], [100.4, 103.2, 100.2, 103]])               # 9:30 breakout -> T1
    sc.evaluate_trade(t, d, i)
    assert t["status"] == "target1" and t["triggered"] and t["pnlPct"] == 3.0


def test_orb_without_intraday_uses_close_for_sl():
    t = trade(source="openmarket", holdDays=0, entry=100, sl=98, t1=103, t2=105, **{"from": "09:30"})
    sc.evaluate_trade(t, daily([[99, 101, 97.5, 100.5]]), None)
    assert t["status"] == "expired" and round(t["pnlPct"], 2) == 0.5


def test_premarket_sl_after_entry():
    t = trade(holdDays=0, entry=100, sl=99, t1=101, t2=102)
    i = intra("2026-12-07", [[99.5, 100.2, 99.4, 100], [100, 100.1, 98.8, 99]])
    sc.evaluate_trade(t, daily([[99.5, 100.2, 98.8, 99]]), i)
    assert t["status"] == "sl" and t["pnlPct"] == -1.0


def test_dip_before_entry_then_target():
    """Price dips below SL before ever reaching entry, then rallies to target: target, not SL."""
    t = trade(holdDays=0, entry=100, sl=99, t1=101, t2=102)
    i = intra("2026-12-07", [[99.5, 99.6, 98.5, 98.8], [98.8, 100.3, 98.7, 100.2], [100.2, 101.4, 100.1, 101.2]])
    sc.evaluate_trade(t, daily([[99.5, 101.4, 98.5, 101.2]]), i)
    assert t["status"] == "target1"


def test_buy_and_sell_times_from_5min_candles():
    t = trade(holdDays=0, entry=100, sl=99, t1=101, t2=102)
    i = intra("2026-12-07", [[99.5, 99.6, 98.5, 98.8], [98.8, 100.3, 98.7, 100.2], [100.2, 100.4, 100.1, 100.3], [100.3, 101.4, 100.1, 101.2]])
    sc.evaluate_trade(t, daily([[99.5, 101.4, 98.5, 101.2]]), i)
    assert t["status"] == "target1" and t["boughtAt"] == "2026-12-07 09:20" and t["soldAt"] == "2026-12-07 09:30"


def test_times_from_daily_candles_and_open_trade():
    t = trade(holdDays=10)
    d = daily([[97, 99, 96, 98], [98, 101, 97, 100.5], [100.5, 116, 100, 115.5]])
    sc.evaluate_trade(t, d)
    assert t["boughtAt"] == "2026-12-08" and t["soldAt"] == "2026-12-09"
    t = trade(holdDays=10)
    sc.evaluate_trade(t, d.iloc[:2])
    assert t["status"] == "open" and t["boughtAt"] == "2026-12-08" and t["soldAt"] is None


def test_time_exit_and_not_triggered_times():
    t = trade(holdDays=0, entry=100, sl=99, t1=105, t2=106)
    i = intra("2026-12-07", [[99.5, 100.2, 99.4, 100], [100, 100.4, 99.8, 100.1], [100.1, 100.3, 99.9, 100.2]])
    sc.evaluate_trade(t, daily([[99.5, 100.4, 99.4, 100.2]]), i)
    assert t["status"] == "expired" and t["boughtAt"] == "2026-12-07 09:15" and t["soldAt"] == "2026-12-07 09:25"
    t = trade(holdDays=0)
    sc.evaluate_trade(t, daily([[97, 99, 96, 98]]))
    assert t["boughtAt"] is None and t["soldAt"] is None


def test_backfill_only_adds_times(monkeypatch):
    d = daily([[97, 99, 96, 98], [98, 101, 97, 100.5], [100.5, 116, 100, 115.5]])
    good = sc.evaluate_trade(trade(holdDays=10), d); good.pop("boughtAt"); good.pop("soldAt")
    wrong = dict(good, symbol="Y", pnlPct=3.0)           # stored result differs -> leave it alone
    saved = {}
    monkeypatch.setattr(sc, "read_json", lambda n, dflt: {"trades": [good, wrong]})
    monkeypatch.setattr(sc, "fetch_daily", lambda s: {"X": d, "Y": d})
    monkeypatch.setattr(sc, "fetch_intraday", lambda *a, **k: {})
    monkeypatch.setattr(sc, "write_json", lambda n, o: saved.update({n: o}))
    sc.run_backfill_times()
    a, b = saved["history.json"]["trades"]
    assert a["boughtAt"] == "2026-12-08" and a["soldAt"] == "2026-12-09" and a["status"] == "target2"
    assert "boughtAt" not in b and b["pnlPct"] == 3.0


def test_intraday_not_triggered():
    t = trade(holdDays=0)
    sc.evaluate_trade(t, daily([[97, 99, 96, 98]]))
    assert t["status"] == "not_triggered" and not t["triggered"]


def test_swing_triggers_next_day_and_hits_t2():
    t = trade(holdDays=10)
    d = daily([[97, 99, 96, 98], [98, 101, 97, 100.5], [100.5, 116, 100, 115.5]])
    sc.evaluate_trade(t, d)
    assert t["status"] == "target2" and t["daysOpen"] == 3 and t["pnlPct"] == 15.0


def test_swing_not_triggered_in_two_days():
    t = trade(holdDays=10)
    sc.evaluate_trade(t, daily([[97, 99, 96, 98], [98, 99.5, 97, 99]]))
    assert t["status"] == "not_triggered"


def test_swing_open_then_expired():
    t = trade(holdDays=2)
    d = daily([[99, 101, 98, 100.5], [100.5, 102, 99, 101], [101, 103, 100, 102]])
    sc.evaluate_trade(t, d.iloc[:2])
    assert t["status"] == "open" and t["pnlPct"] == 1.0
    t2 = trade(holdDays=2)
    sc.evaluate_trade(t2, d)
    assert t2["status"] == "expired" and t2["pnlPct"] == 2.0


def test_pending_when_no_bars_yet():
    t = trade(date="2026-12-20")
    sc.evaluate_trade(t, daily([[99, 101, 98, 100]]))
    assert t["status"] == "pending" and t["daysOpen"] == 0


# ---------------------------------------------------------------- screener
def test_trading_days_skip_holidays():
    from datetime import date
    assert sc.next_trading_day(date(2026, 12, 24)) == date(2026, 12, 28)   # Christmas Friday + weekend
    assert not sc.is_trading_day(date(2026, 12, 25)) and sc.is_trading_day(date(2026, 12, 24))
    assert all(date.fromisoformat(d).weekday() < 5 for d in sc.HOLIDAYS)


@pytest.mark.parametrize("hour", [8, 10, 16])
def test_auto_on_holiday_never_scans_open_market(monkeypatch, hour):
    from datetime import datetime
    calls = []
    monkeypatch.setattr(sc, "now_ist", lambda: datetime(2026, 12, 25, hour, 0, tzinfo=IST))
    for f in ("run_eod", "run_premarket", "run_openmarket"):
        monkeypatch.setattr(sc, f, lambda f=f: calls.append(f))
    sc.run_auto()
    assert calls == ["run_eod", "run_premarket"]


@pytest.mark.parametrize("hour", [8, 16])
def test_holiday_picks_are_for_next_trading_day(monkeypatch, hour):
    from datetime import datetime
    saved = {}
    monkeypatch.setattr(sc, "now_ist", lambda: datetime(2026, 12, 25, hour, 0, tzinfo=IST))
    monkeypatch.setattr(sc, "load_symbols", lambda: [])
    monkeypatch.setattr(sc, "fetch_daily", lambda s: {})
    monkeypatch.setattr(sc, "market_mood", lambda d: {})
    monkeypatch.setattr(sc, "write_json", lambda n, o: saved.update({n: o}))
    monkeypatch.setattr(sc, "add_to_history", lambda *a: None)
    sc.run_premarket()
    assert saved["premarket.json"]["tradeDate"] == "2026-12-28"


def test_next_trading_day_skips_weekend():
    from datetime import date
    assert sc.next_trading_day(date(2026, 12, 11)) == date(2026, 12, 14)   # Fri -> Mon
    assert sc.next_trading_day(date(2026, 12, 10)) == date(2026, 12, 11)


def test_rnd_tick_size():
    assert sc.rnd(100.03) == 100.05 and sc.rnd(100.02) == 100.0


def test_evaluate_levels_are_consistent():
    """Any pick produced must have SL < entry < T1 < T2 on the NSE tick grid."""
    data = sc.demo_daily(sc.load_symbols()[:60])
    picks = [p for s, d in data.items() if (p := sc.evaluate(s, d))]
    assert picks, "demo data should produce some picks"
    for p in picks:
        assert p["sl"] < p["entry"] < p["t1"] < p["t2"], p
        for k in ("entry", "sl", "t1", "t2"):
            assert abs(p[k] * 20 - round(p[k] * 20)) < 1e-6, (k, p[k])
        assert 1 <= p["score"] <= 99


def test_premarket_drops_partial_candle(tmp_path, monkeypatch):
    monkeypatch.setattr(sc, "DATA", tmp_path)
    today = sc.now_ist().date()
    base = sc.demo_daily(["AAA", "BBB"])
    for s, d in base.items():   # add a fake "today" partial bar
        extra = d.iloc[-1:].copy(); extra.index = pd.DatetimeIndex([pd.Timestamp(today)])
        base[s] = pd.concat([d, extra])
    monkeypatch.setattr(sc, "fetch_daily", lambda syms: base)
    monkeypatch.setattr(sc, "load_symbols", lambda: ["AAA", "BBB"])
    sc.run_premarket()
    import json
    out = json.loads((tmp_path / "premarket.json").read_text())
    after_close = sc.now_ist().hour * 60 + sc.now_ist().minute >= 930
    if not after_close:
        assert out["basedOn"] < str(today)
        assert out["tradeDate"] == str(today)
    else:
        assert out["tradeDate"] == str(sc.next_trading_day(today))


@pytest.mark.parametrize("when,expected", [
    ("2026-12-10 08:30", ["premarket"]),
    ("2026-12-10 10:07", ["openmarket"]),
    ("2026-12-10 13:00", []),
    ("2026-12-10 16:45", ["eod", "premarket"]),
    ("2026-12-12 11:00", ["eod", "premarket"]),     # Saturday
])
def test_auto_mode_routes_by_time(monkeypatch, when, expected):
    from datetime import datetime
    calls = []
    monkeypatch.setattr(sc, "run_eod", lambda: calls.append("eod"))
    monkeypatch.setattr(sc, "run_premarket", lambda: calls.append("premarket"))
    monkeypatch.setattr(sc, "run_openmarket", lambda: calls.append("openmarket"))
    t = datetime.fromisoformat(when).replace(tzinfo=sc.IST)
    monkeypatch.setattr(sc, "now_ist", lambda: t)
    sc.run_auto()
    assert calls == expected
