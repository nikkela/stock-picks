# End-to-end app test. Run: (cd public && python -m http.server 8765) then: python tests/e2e_app.py
# Needs: pip install playwright && playwright install chromium
import json, re, sys
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8765/"
IST = timezone(timedelta(hours=5, minutes=30))
pm = json.load(open(__import__("pathlib").Path(__file__).resolve().parent.parent / "public/data/premarket.json"))
picks = {p["symbol"]: p for p in pm["picks"]}
order = [p["symbol"] for p in pm["picks"]]
TD = datetime.fromisoformat(pm["tradeDate"])
def at(h, m, days=0):
    return (TD + timedelta(days=days)).replace(hour=h, minute=m, tzinfo=IST)
SAT = 5 - TD.weekday() if TD.weekday() < 5 else 7
fails, passes = [], 0
OM_RAW = (__import__("pathlib").Path(__file__).resolve().parent.parent / "public/data/openmarket.json").read_text()
def ix_row(key, name, prev, price):
    return dict(key=key, name=name, price=price, prevClose=prev, open=prev * 1.001, high=price * 1.002, low=prev * 0.995,
                time=1, spark=[round(prev * (1 + (price / prev - 1) * i / 20), 2) for i in range(21)])
INDICES = {"at": 1796889063000, "indices": [ix_row("nifty", "Nifty 50", 24400.5, 24512.3), ix_row("sensex", "Sensex", 80500, 80210.75),
           ix_row("bank", "Bank Nifty", 52000, 52310), ix_row("fin", "Fin Service", 24000, 24100), ix_row("it", "Nifty IT", 41000, 40800),
           ix_row("metal", "Nifty Metal", 9000, 9100), ix_row("auto", "Nifty Auto", 23000, 23100), ix_row("pharma", "Nifty Pharma", 22000, 21900),
           ix_row("fmcg", "Nifty FMCG", 55000, 55100), ix_row("energy", "Nifty Energy", 35000, 35200), ix_row("psubank", "PSU Bank", 7000, 7050),
           {"key": "realty", "name": "Nifty Realty", "error": 404}]}

def check(cond, msg):
    global passes
    if cond: passes += 1
    else: fails.append(msg); print("  FAIL:", msg)

# price scenario per symbol: factor of entry (hi/lo derived)
scenario = {}
def default_scenario():
    sc = {}
    kinds = ["wait", "buy", "t1", "sl", "chase", "active"]
    for i, s in enumerate(order): sc[s] = kinds[i % 6]
    return sc

def quote_for(sym):
    p = picks.get(sym)
    if not p:
        if sym == "SBIN": return dict(price=812.4, dayHigh=820, dayLow=805, prevClose=808)
        return {"error": 404}
    e, sl, t1 = p["entry"], p["sl"], p["t1"]
    k = scenario.get(sym, "wait")
    m = {"wait": (e*0.995, e*0.998, e*0.98), "buy": (e*1.002, e*1.003, e*0.99), "t1": (t1*1.001, t1*1.002, e*0.99),
         "sl": (sl*0.999, e*1.004, sl*0.998), "chase": (e*1.015, e*1.016, e), "active": (e*1.007, e*1.008, e),
         "below_sl_untriggered": (sl*0.98, sl*0.99, sl*0.97)}[k]
    return dict(price=round(m[0], 2), dayHigh=round(m[1], 2), dayLow=round(m[2], 2), prevClose=p["prevClose"])

def handle(route):
    q = parse_qs(urlparse(route.request.url).query).get("s", [""])[0]
    syms = [s for s in q.split(",") if s]
    route.fulfill(status=200, content_type="application/json",
                  body=json.dumps({"at": 1796889063000, "quotes": {s: quote_for(s) for s in syms}}))

def new_page(b, when, vp=(390, 844), dark=False, storage=None):
    ctx = b.new_context(viewport={"width": vp[0], "height": vp[1]}, color_scheme="dark" if dark else "light",
                        accept_downloads=True, service_workers="block")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.clock.install(time=when)
    pg.route("**/api/quotes**", handle)
    def flow_route(route):
        q = parse_qs(urlparse(route.request.url).query).get("s", [""])[0]
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"at": 1, "flow": {x: {"buyPct": 30 + (len(x) * 7) % 45, "volume": 100000, "candles": 40} for x in q.split(",") if x}}))
    pg.route("**/api/flow**", flow_route)
    pg.route("**/api/indices**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(INDICES)))
    def pm_route(route):
        d = json.loads(json.dumps(pm)); d["picks"][2]["holdDays"] = 0; d["picks"][2]["timeframe"] = "Intraday"
        route.fulfill(status=200, content_type="application/json", body=json.dumps(d))
    pg.route("**/data/premarket.json*", pm_route)
    def om_route(route):   # default: no after-open picks for today (A2 overrides this)
        d = json.loads(OM_RAW); d["tradeDate"] = (TD - timedelta(days=1)).strftime("%Y-%m-%d")
        route.fulfill(status=200, content_type="application/json", body=json.dumps(d))
    pg.route("**/data/openmarket.json*", om_route)
    pg.add_init_script("localStorage.setItem('installSeen','1');" + (storage or ""))
    pg.goto(BASE); pg.wait_for_timeout(1200)
    return ctx, pg, errs

def statuses(pg):
    return [(c.get_attribute("data-sym"), (c.query_selector(".live").inner_text() if c.query_selector(".live") else "")) for c in pg.query_selector_all(".card")]

with sync_playwright() as p:
    b = p.chromium.launch()

    # ---------------- A. market open 10:30 ----------------
    print("A. market open 10:30 IST")
    scenario = default_scenario()
    ctx, pg, errs = new_page(b, at(10, 30))
    check("Market Open" in pg.inner_text("#mktStatus"), "status shows Market Open")
    st = statuses(pg)
    check(len(st) == 15, f"15 cards rendered (got {len(st)})")
    rank = {"Buy zone": 0, "In trade": 1, "Target 1": 2, "Waiting": 3, "Already moved": 6, "Stop loss": 9}
    ranks = [next((v for k, v in rank.items() if k in s), 5) for _, s in st]
    check(ranks == sorted(ranks), f"cards sorted buy-first/SL-last: {ranks}")
    check("Buy zone" in st[0][1] and "Stop loss" in st[-1][1], "first card buy, last card SL")
    check(pg.locator(".paper-trade").count() == 0, "no paper-trade box anywhere")
    check(pg.locator(".card .ring").count() == 0, "score ring removed from cards")
    check(pg.locator(".card .flow-bar").count() == 15, f"buyers/sellers bar on every card ({pg.locator('.card .flow-bar').count()})")
    lbl = pg.inner_text(".card .flow-lbl >> nth=0")
    import re as _re
    nums = list(map(int, _re.findall(r"(\d+)%", lbl)))
    check(len(nums) == 2 and sum(nums) == 100, f"buyers + sellers = 100% ({lbl!r})")
    # market indices strip
    tiles = pg.locator("#ixRow .ix")
    check(tiles.count() == 11, f"11 index tiles, broken one hidden ({tiles.count()})")
    t0 = tiles.first.inner_text()
    check("Nifty 50" in t0 and "24,512.30" in t0 and "+0.46%" in t0 and "+111.80" in t0, f"Nifty tile: price + change ({t0!r})")
    check("Open" in t0 and "24,424.90" in t0 and "Prev close" in t0 and "24,400.50" in t0, "Nifty tile: open & prev close")
    check("-0.36%" in tiles.nth(1).inner_text() and tiles.nth(1).locator("path[stroke='var(--red)']").count() == 1, "Sensex tile red when down")
    check(tiles.first.locator("svg line").count() == 1, "chart has prev-close line")
    check("Live" in pg.inner_text("#ixTime"), "indices marked live in market hours")
    check(pg.evaluate("document.querySelector('#ixRow').scrollWidth > document.querySelector('#ixRow').clientWidth"), "strip scrolls sideways")
    # tags on every card
    tags = pg.evaluate("[...document.querySelectorAll('.card')].map(c => [c.dataset.sym, [...c.querySelectorAll('.tag')].map(t => t.textContent)])")
    info = pg.evaluate("window.STOCK_INFO")
    check(all(t and t[-1] == info[s]["sector"] for s, t in tags), f"each card shows its sector: {tags[:3]}")
    check(all(("Nifty 50" in t) == info[s]["n50"] for s, t in tags), "Nifty 50 tag only on Nifty 50 stocks")
    # tap a sector tile -> only that sector's picks
    keys = ["bank", "it", "metal", "auto", "pharma", "fmcg", "energy", "fin"]
    key = next((k for k in keys if any(info[s]["key"] == k for s, _ in tags)), None)
    if key:
        want = sum(info[s]["key"] == key for s, _ in tags)
        pg.click(f'.ix[data-ix="{key}"]'); pg.wait_for_timeout(400)
        shown = pg.evaluate("[...document.querySelectorAll('.card')].map(c => c.dataset.sym)")
        check(len(shown) == want and all(info[s]["key"] == key for s in shown), f"{key} tile shows only {key} picks ({len(shown)}/{want})")
        check(pg.locator(f'.ix[data-ix="{key}"].on').count() == 1 and "Showing" in pg.inner_text(".ix-filter"), "tapped tile highlighted + banner")
        pg.click(f'.ix[data-ix="{key}"]'); pg.wait_for_timeout(400)
        check(pg.locator(".card").count() == 15, "tap again shows all")
    pg.click('.ix[data-ix="nifty"]'); pg.wait_for_timeout(400)
    n50 = sum(info[s]["n50"] for s, _ in tags)
    check(pg.locator(".card").count() == n50, f"Nifty 50 tile shows Nifty 50 picks ({n50})")
    pg.click("#ixClear"); pg.wait_for_timeout(400)
    check(pg.locator(".card").count() == 15 and pg.locator(".ix.on").count() == 0, "Show all clears the filter")
    pg.click('.ix[data-ix="sensex"]'); pg.wait_for_timeout(300)
    check(pg.locator(".card").count() == 15, "Sensex tile doesn't filter")
    # chips filter
    chips = [c.inner_text() for c in pg.query_selector_all(".chip")]
    if len(chips) > 1:
        pg.click(f".chip >> text={chips[1]}"); pg.wait_for_timeout(300)
        n = len(pg.query_selector_all(".card"))
        check(0 < n < 15, f"filter {chips[1]} reduces cards ({n})")
        pg.click(".chip >> text=All"); pg.wait_for_timeout(300)
    # CSV
    with pg.expect_download() as dl:
        pg.click("#downloadCsv")
    path = dl.value.path(); csv = open(path, encoding="utf-8-sig").read().splitlines()
    check(len(csv) == 16 and csv[0].startswith('"Symbol"'), f"CSV has header + 15 rows ({len(csv)})")
    # detail sheet
    first = pg.query_selector(".card").get_attribute("data-sym")
    pg.click(".card >> nth=0"); pg.wait_for_timeout(400)
    body = pg.inner_text("#sheetBody")
    check("Paper trade ·" not in body and "Paper Buy" in body, "sheet: no paper-trade box, has Paper Buy")
    check("Buy zone" in body, "sheet shows live status")
    check("SCORE" in body.upper() and "Buyers" in body, "sheet shows score and buyers/sellers")
    check("WHEN TO BUY" in body.upper() and "WHEN TO SELL" in body.upper(), "sheet shows when to buy / sell")
    check("3:15 PM" in body, "sell-by time shown")
    # buy with double-click guard
    pg.click("#sheetPaperBuy"); pg.wait_for_timeout(500)
    check("QUANTITY" in pg.inner_text("#sheetBody").upper(), "buy sheet opens with quantity")
    pg.dblclick("#bGo"); pg.wait_for_timeout(500)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(len(pf["positions"]) == 1, f"double-tap buys once ({len(pf['positions'])})")
    pos = pf["positions"][0]
    check(pos["sym"] == first and pos["sl"] == picks[first]["sl"], "position has pick SL")
    check(pg.locator(f'.card[data-sym="{first}"] .own').count() == 1, "'You own' badge appears immediately")
    check("You " in pg.inner_text(f'.card[data-sym="{first}"] .live'), "card shows your own ₹ P&L")
    others = [s for s, v in st if "Buy zone" not in v]
    # buy a pick that is below SL -> warning and no SL attached
    sl_sym = [s for s, v in st if "Stop loss" in v][0]
    pg.click(f'.card[data-sym="{sl_sym}"]'); pg.wait_for_timeout(300); pg.click("#sheetPaperBuy"); pg.wait_for_timeout(500)
    check("below the stop loss" in pg.inner_text("#sheetBody"), "warning when buying below SL")
    pg.click("#bGo"); pg.wait_for_timeout(400)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    p2 = [x for x in pf["positions"] if x["sym"] == sl_sym][0]
    check(p2["sl"] is None, "no SL attached for invalid pick")
    pg.clock.fast_forward("00:31"); pg.wait_for_timeout(600)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(any(x["sym"] == sl_sym for x in pf["positions"]), "invalid pick not instantly auto-sold")

    # portfolio tab
    pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(600)
    check(pg.locator(".pos").count() == 2, "portfolio shows 2 positions")
    pg.wait_for_timeout(400)
    check(pg.locator(".pos .flow-bar").count() == 2, "positions show buyers/sellers")
    txt = pg.inner_text(".pos >> nth=0")
    check("BUY PRICE" in txt.upper() and "LIVE PRICE" in txt.upper(), "position shows buy & live price")
    check("BOUGHT" in txt.upper() and "SELL BY" in txt.upper() and "HELD" in txt.upper(), f"position shows bought / held / sell-by")
    # typing survives refresh
    pg.click("#buySym"); pg.keyboard.type("SBI")
    pg.clock.fast_forward("00:31"); pg.wait_for_timeout(600)
    check(pg.input_value("#buySym") == "SBI", f"typed text kept after refresh ({pg.input_value('#buySym')!r})")
    pg.keyboard.type("N"); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    check("Paper Buy · SBIN" in pg.inner_text("#sheetBody"), "buy any stock: SBIN sheet")
    pg.click(".presets .chip >> text=Max"); pg.click("#bGo"); pg.wait_for_timeout(500)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(pf["cash"] >= 0 and pf["cash"] < 812.4, f"Max uses available cash, cash left {pf['cash']}")
    # insufficient cash
    pg.fill("#buySym", "SBIN"); pg.click("#buyAny button"); pg.wait_for_timeout(500)
    check("Not enough paper cash" in pg.inner_text("#sheetBody"), "insufficient cash message")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    # invalid & unknown symbols
    pg.fill("#buySym", "@@"); pg.click("#buyAny button"); pg.wait_for_timeout(400)
    check("valid NSE symbol" in pg.inner_text("#sheetBody"), "invalid symbol message")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.fill("#buySym", "NOTREAL"); pg.click("#buyAny button"); pg.wait_for_timeout(500)
    check("Couldn't find a price" in pg.inner_text("#sheetBody"), "unknown symbol message")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    # sell
    cash_before = pg.evaluate("JSON.parse(localStorage.getItem('pf')).cash")
    own = next(x for x in pf["positions"] if x["sym"] == "SBIN")["qty"]
    pg.click(".pos:has-text(\"SBIN\") [data-sell]"); pg.wait_for_timeout(600)
    body = pg.inner_text("#sheetBody")
    check("Sell · SBIN" in body and pg.inner_text("#sQty") == str(own) and f"Sell all {own} shares" in pg.inner_text("#sGo"), f"sell sheet starts at all {own} shares")
    check(pg.locator("#sAll").is_hidden(), "separate Sell all hidden when all chosen")
    check(pg.locator(".presets .chip.on").inner_text() == "All", "All chip highlighted")
    pg.click(".presets .chip >> text=50%"); pg.wait_for_timeout(200)
    half = own // 2
    check(pg.inner_text("#sQty") == str(half) and pg.inner_text("#sLeft") == str(own - half), f"50% chooses {half}, leaves {own - half}")
    check(pg.locator("#sAll").is_visible() and f"Sell {half} of {own}" in pg.inner_text("#sGo"), "partial button + Sell all button shown")
    check(pg.inner_text("#sGet") == "₹" + f"{half * 812.4:,.0f}" or str(round(half * 812.4)) in pg.inner_text("#sGet").replace(",", ""), f"you get amount ({pg.inner_text('#sGet')})")
    pg.click("#sMinus"); pg.click("#sPlus"); pg.click("#sPlus")
    check(pg.inner_text("#sQty") == str(min(own, half + 1)), "stepper changes quantity")
    for _ in range(own + 3): pg.click("#sPlus")
    check(pg.inner_text("#sQty") == str(own), "can't sell more than you own")
    for _ in range(own + 3): pg.click("#sMinus")
    check(pg.inner_text("#sQty") == "1", "can't sell less than 1")
    pg.click(".presets .chip >> text=50%"); pg.dblclick("#sGo"); pg.wait_for_timeout(600)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    left = next((x["qty"] for x in pf["positions"] if x["sym"] == "SBIN"), 0)
    check(left == own - half and len(pf["closed"]) == 1 and pf["closed"][0]["qty"] == half, f"partial sell: sold {half}, {left} left (double-tap sells once)")
    check(abs(pf["cash"] - (cash_before + half * 812.4)) < 0.02, "cash grows by shares sold only")
    check(f"{own - half} share" in pg.inner_text(".pos:has-text(\"SBIN\") [data-sell]"), "position shows shares left")
    pg.click(".pos:has-text(\"SBIN\") [data-sell]"); pg.wait_for_timeout(600)
    pg.click(".presets .chip >> text=25%"); pg.click("#sAll"); pg.wait_for_timeout(600)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(not any(x["sym"] == "SBIN" for x in pf["positions"]) and len(pf["closed"]) == 2 and pf["closed"][0]["qty"] == own - half, "Sell all sells the rest")
    check(pf["cash"] > cash_before, "sell adds cash and closed trade")
    check(pg.locator(".row").count() == 2, "closed trade rows shown")
    rt = pg.inner_text(".row")
    check(rt.count("🟢") == 1 and rt.count("🔴") == 1 and "⏱" in rt, f"closed trade shows buy & sell time ({rt!r})")
    # auto exit at SL for the owned buy-zone pick
    scenario[first] = "sl"
    pg.clock.fast_forward("00:31"); pg.wait_for_timeout(700)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(any(c["sym"] == first and c["reason"] == "Stop loss hit" for c in pf["closed"]), f"auto-sell at SL: {[ (c['sym'],c['reason']) for c in pf['closed']]}")
    # persistence
    pg.reload(); pg.wait_for_timeout(1200); pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
    pf2 = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(pg.locator(".pos").count() == len(pf2["positions"]), "positions persist after reload")
    # reset
    pg.click("#pfReset"); pg.wait_for_timeout(300); pg.click("#pfYes"); pg.wait_for_timeout(400)
    pf = pg.evaluate("JSON.parse(localStorage.getItem('pf'))")
    check(pf["cash"] == 20000 and not pf["positions"] and not pf["closed"], "reset to ₹20,000")
    # record + after open tabs
    pg.click("[data-tab=history]"); pg.wait_for_timeout(600)
    check(pg.locator(".paper").count() == 1 and pg.locator(".row").count() >= 1, "record tab renders")
    pg.click("#paperEdit"); pg.wait_for_timeout(300); pg.click("#pPos .chip >> text=2"); pg.click("#pSave"); pg.wait_for_timeout(500)
    check("2 trades at a time" in pg.inner_text(".paper-sub"), "edit amounts saves")
    pg.click("[data-tab=openmarket]"); pg.wait_for_timeout(500)
    check("No picks yet" in pg.inner_text("#list") and pg.locator(".card").count() == 0, "old after-open picks are hidden")
    check("no longer valid" in pg.inner_text("#list"), "says the old after-open picks have expired")
    # alerts denied
    pg.click("[data-tab=premarket]"); pg.wait_for_timeout(500)
    pg.click("#alertsBtn"); pg.wait_for_timeout(400)
    check("Alerts" in pg.inner_text("#alertsBtn"), "alerts button handles permission")
    check(not errs, f"no JS errors in A: {errs[:3]}")
    ctx.close()

    # ---------------- A2. today's after-open picks are shown ----------------
    print("A2. after-open picks for today")
    om = json.load(open(__import__("pathlib").Path(__file__).resolve().parent.parent / "public/data/openmarket.json"))
    om["tradeDate"] = pm["tradeDate"]
    ctx, pg, errs = new_page(b, at(10, 30))
    pg.route("**/data/openmarket.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(om)))
    pg.reload(); pg.wait_for_timeout(1200)
    check(pg.locator(".seg.active").inner_text() == "After Open", "app opens After Open tab when today's picks exist")
    pg.click("[data-tab=openmarket]"); pg.wait_for_timeout(700)
    check(pg.locator(".card").count() == len(om["picks"]), f"today's after-open picks shown ({pg.locator('.card').count()}/{len(om['picks'])})")
    check(pg.locator(".card .tags").count() == len(om["picks"]), "after-open cards have tags")
    check(not errs, f"no JS errors in A2: {errs[:3]}")
    ctx.close()

    # ---------------- B. 15:20 intraday exit ----------------
    print("B. 15:20 IST")
    scenario = {s: "active" for s in order}
    ctx, pg, errs = new_page(b, at(15, 20))
    intr = [order[2]]
    if intr:
        check("3:15 PM" in pg.inner_text(f'.card[data-sym="{intr[0]}"] .live'), "intraday pick shows 3:15 exit")
    else:
        print("  (no intraday picks today — skipped)")
    check(not errs, f"no JS errors in B: {errs[:3]}")
    ctx.close()

    # ---------------- C. 17:00 closed ----------------
    print("C. 17:00 IST")
    ctx, pg, errs = new_page(b, at(17, 0))
    check("Market Closed" in pg.inner_text("#mktStatus"), "17:00 shows Market Closed")
    check("Last price" in pg.inner_text("#liveTime"), "shows last price label")
    check("Last price" in pg.inner_text("#ixTime") and pg.locator("#ixRow .ix").count() == 11, "indices show last price after close")
    if intr:
        check("Day over" in pg.inner_text(f'.card[data-sym="{intr[0]}"] .live'), "intraday shows day over after close")
    check(not errs, f"no JS errors in C: {errs[:3]}")
    ctx.close()

    # ---------------- C2. no buying or selling when the market is closed ----------------
    print("C2. trades blocked when closed")
    held1 = "if(!localStorage.getItem('pf'))localStorage.setItem('pf', JSON.stringify({v:1,start:20000,cash:9000,positions:[{id:1,sym:'SBIN',qty:5,buy:800,time:Date.now(),sl:null,t1:null,t2:null,setup:'Manual'}],closed:[],autoExit:true}));"
    get_pf = "JSON.parse(localStorage.getItem('pf'))"
    for when, label in [(at(9, 14), "9:14"), (at(15, 30), "15:30"), (at(20, 0), "20:00"), (at(11, 0, SAT), "Saturday")]:
        ctx, pg, errs = new_page(b, when, storage=held1)
        pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
        check(pg.locator("[data-sell]").is_disabled() and "Market closed" in pg.inner_text("[data-sell]"), f"sell disabled at {label}")
        pg.fill("#buySym", "SBIN"); pg.click("#buyAny button"); pg.wait_for_timeout(500)
        check(pg.locator("#bGo").is_disabled() and "Market closed" in pg.inner_text("#bGo"), f"buy disabled at {label}")
        pg.click("#bMinus")
        check(pg.locator("#bGo").is_disabled(), f"buy stays disabled after changing qty at {label}")
        check(not errs, f"no JS errors in C2: {errs[:3]}")
        ctx.close()
    # screens opened at 3:29 PM, tapped after 3:30 PM
    ctx, pg, errs = new_page(b, at(15, 29), storage=held1)
    pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
    check(pg.locator("[data-sell]").is_enabled(), "sell enabled at 15:29")
    pg.fill("#buySym", "SBIN"); pg.click("#buyAny button"); pg.wait_for_timeout(500)
    check(pg.locator("#bGo").is_enabled(), "buy enabled at 15:29")
    pg.clock.fast_forward("02:00"); pg.wait_for_timeout(400)
    pg.evaluate("document.querySelector('#bGo').click()"); pg.wait_for_timeout(400)
    check("Market closed" in pg.inner_text("#sheetBody"), "late buy tap refused")
    pg.evaluate("document.querySelector('[data-sell]').click()"); pg.wait_for_timeout(500)
    check(pg.inner_text("#sheetBody").startswith("Market closed"), "late sell tap refused, titled Market closed")
    pf = pg.evaluate(get_pf)
    check(len(pf["positions"]) == 1 and not pf["closed"], "late sell tap changes nothing")
    # sell sheet opened at 3:29, confirmed after 3:30
    ctx2, pg2, errs2 = new_page(b, at(15, 29), storage=held1)
    pg2.click("[data-tab=portfolio]"); pg2.wait_for_timeout(500)
    pg2.click("[data-sell]"); pg2.wait_for_timeout(600)
    check(pg2.locator("#sGo").is_visible(), "sell sheet opens at 15:29")
    pg2.clock.fast_forward("02:00"); pg2.wait_for_timeout(300)
    pg2.click("#sGo"); pg2.wait_for_timeout(400)
    check("Market closed" in pg2.inner_text("#sheetBody") and not pg2.evaluate(get_pf)["closed"], "sell confirmed after 3:30 is refused")
    check(not errs2, f"no JS errors in late sell sheet: {errs2[:3]}")
    ctx2.close()
    check(len(pf["positions"]) == 1 and not pf["closed"] and pf["cash"] == 9000, "late taps change nothing")
    check(not errs, f"no JS errors in C2 late: {errs[:3]}")
    ctx.close()

    # ---------------- C3. NSE holiday (Christmas, Friday) ----------------
    print("C3. NSE holiday")
    ctx, pg, errs = new_page(b, datetime(2026, 12, 25, 11, 0, tzinfo=IST), storage=held1)
    check("Holiday" in pg.inner_text("#mktStatus") and "Christmas" in pg.inner_text("#mktStatus"), "header shows the holiday")
    pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
    check(pg.locator("[data-sell]").is_disabled() and "28 Dec" in pg.inner_text("[data-sell]"), f"sell disabled, next open shown: {pg.inner_text('[data-sell]')}")
    pg.fill("#buySym", "SBIN"); pg.click("#buyAny button"); pg.wait_for_timeout(500)
    check(pg.locator("#bGo").is_disabled() and "Christmas" in pg.inner_text("#sheetBody") and "28 Dec" in pg.inner_text("#sheetBody"), "buy disabled with reason")
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "holiday screen fits the phone")
    check(not errs, f"no JS errors in C3: {errs[:3]}")
    ctx.close()
    ctx, pg, errs = new_page(b, datetime(2026, 12, 28, 11, 0, tzinfo=IST), storage=held1)
    pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
    check("Market Open" in pg.inner_text("#mktStatus") and pg.locator("[data-sell]").is_enabled(), "trading works again on Mon 28 Dec")
    ctx.close()

    # ---------------- D. Saturday + 8 AM ----------------
    print("D. Saturday / 8 AM")
    ctx, pg, errs = new_page(b, at(11, 0, SAT))
    check("Market Closed" in pg.inner_text("#mktStatus"), "Saturday shows Market Closed")
    check(pg.locator(".card .live:not([hidden])").count() == 0, "no live status on old picks (Saturday)")
    ctx.close()
    ctx, pg, errs = new_page(b, at(8, 0))
    check("Opens 9:15" in pg.inner_text("#mktStatus"), "8 AM shows Opens 9:15")
    check(not errs, f"no JS errors in D: {errs[:3]}")
    ctx.close()

    # ---------------- F. auto paper account uses live prices ----------------
    print("F. auto account live prices")
    s0 = order[0]; e0 = picks[s0]["entry"]
    trade = dict(date=(TD - timedelta(days=1)).strftime("%Y-%m-%d"), symbol=s0, source="premarket", setup="Momentum", holdDays=3,
                 entry=e0, sl=picks[s0]["sl"], t1=picks[s0]["t1"], t2=picks[s0]["t2"], status="open", triggered=True, daysOpen=1, pnlPct=-9.99)
    gone = {**trade, "symbol": "NOQUOTE", "entry": 100, "pnlPct": 1.23}
    closed = {**trade, "symbol": order[1], "entry": 100, "status": "sl", "pnlPct": -2.5}
    def hist_route(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"trades": [trade, gone, closed], "summary": {}}))
    cap = "localStorage.setItem('paper', JSON.stringify({v:2,capital:200000,maxPos:4}));"
    for when, label in [(at(10, 30), "Live price"), (at(17, 0), "Last price")]:
        scenario = {s: "active" for s in order}
        ctx, pg, errs = new_page(b, when, storage=cap)
        pg.route("**/data/history.json*", hist_route)
        pg.click("[data-tab=history]"); pg.wait_for_timeout(900)
        h = pg.locator(".hold").all_inner_texts()
        check(len(h) == 2 and label in h[0] and "+0.70%" in h[0], f"open trade valued at {label}: {h}")
        check("+1.23%" in h[1] and "Last update" in h[1], f"no quote falls back to saved result: {h[1:]}")
        check("-2.50%" in pg.inner_text(".table").replace("\u2212", "-"), "closed trade keeps its booked result")
        if label == "Live price":
            before = pg.inner_text(".paper-big")
            scenario[s0] = "chase"
            pg.clock.fast_forward("00:31"); pg.wait_for_timeout(700)
            check("+1.50%" in pg.locator(".hold").first.inner_text(), "auto account refreshes after 30 sec")
            check("Live" in pg.inner_text("#liveTime"), "live time shown on track record")
            check(pg.inner_text(".paper-big") != before, "account total moves with the live price")
        check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "track record fits the phone")
        check(not errs, f"no JS errors in F: {errs[:3]}")
        ctx.close()

    # ---------------- G. record: buy/sell times, latest first, previous behind a button ----------------
    print("G. record times + previous history")
    ds = lambda n: (TD + timedelta(days=n)).strftime("%Y-%m-%d")
    s0, s1, s2 = order[0], order[1], order[2]
    base = dict(source="premarket", setup="Momentum", sl=90, t1=110, t2=120, daysOpen=1)
    G = [dict(base, date=ds(0), symbol=s0, holdDays=3, entry=100, status="open", triggered=True, pnlPct=1.0, boughtAt=ds(0) + " 09:35", soldAt=None),
         dict(base, date=ds(0), symbol=s1, holdDays=0, entry=100, status="pending", triggered=False, pnlPct=None),
         dict(base, date=ds(3), symbol=s2, holdDays=3, entry=100, status="pending", triggered=False, pnlPct=None),
         dict(base, date=ds(-1), symbol=s1, holdDays=0, entry=100, status="sl", triggered=True, pnlPct=-2.0, boughtAt=ds(-1) + " 13:05", soldAt=ds(-1) + " 14:40"),
         dict(base, date=ds(-1), symbol=s2, holdDays=0, entry=100, status="target1", triggered=True, pnlPct=3.0),   # older trade: no times saved
         dict(base, date=ds(-2), symbol=s0, holdDays=5, entry=100, status="expired", triggered=True, pnlPct=0.5, boughtAt=ds(-2), soldAt=ds(1) + " 15:25")]
    ctx, pg, errs = new_page(b, at(11, 0), storage="localStorage.setItem('paper', JSON.stringify({v:2,capital:200000,maxPos:4}));")
    pg.route("**/data/history.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"trades": G, "summary": {}})))
    pg.click("[data-tab=history]"); pg.wait_for_timeout(800)
    heads = pg.locator(".day-head").all_inner_texts()
    check(len(heads) == 2 and heads[0].startswith("Next trading day") and heads[1].startswith("Today"), f"latest days on top: {heads}")
    check(pg.locator(".days .row").count() == 3, f"only latest picks shown first ({pg.locator('.days .row').count()})")
    more = pg.inner_text("#histMore")
    check("Show previous history" in more and "3 picks" in more, f"previous history button: {more!r}")
    r0 = pg.locator(f".days .row:has-text('{s0}')").first.inner_text()
    check("Bought" in r0 and "9:35 AM" in r0 and "Sell by" in r0 and "3:15 PM" in r0, f"open trade: bought time + sell by ({r0!r})")
    hold = pg.locator(".hold").first.inner_text()
    check("Bought" in hold and "9:35 AM" in hold and "Sell by" in hold, f"held shares show bought + sell by ({hold!r})")
    check("Bought" not in pg.locator(f".days .row:has-text('{s1}')").first.inner_text(), "waiting pick shows no buy time")
    # auto account buy & sell history: 4 bought trades -> 4 buys + 3 sells, newest first
    check(pg.locator(".txn").count() == 0 and pg.get_attribute("#logToggle", "aria-expanded") == "false", "history starts collapsed")
    check("Auto Buy & Sell History" in pg.inner_text("#logToggle"), "history is named Auto Buy & Sell History")
    check(pg.evaluate("(() => { const c = document.querySelector('.txn-card'), h = [...document.querySelectorAll('h3.sec')].find(e => e.textContent.startsWith('Picks')); return !!c && !!h && c.nextElementSibling === h; })()"), "history sits right before the Picks section")
    check("4 buys · 3 sells" in pg.inner_text("#logToggle"), "history header counts buys and sells")
    pg.click("#logToggle"); pg.wait_for_timeout(400)
    tx = pg.locator(".txn").all_inner_texts()
    check(len(tx) == 7 and pg.get_attribute("#logToggle", "aria-expanded") == "true", f"tap opens buy & sell history with 7 entries ({len(tx)})")
    check(tx and tx[0].startswith("SELL") and s0 in tx[0] and "3:25 PM" in tx[0], f"newest entry first: {tx[:1]!r}")
    sl_sell = next((x for x in tx if x.startswith("SELL") and s1 in x), "")
    check("2:40 PM" in sl_sell and "500 ×" in sl_sell and "−₹1,000" in sl_sell, f"sell shows time, qty and ₹ result ({sl_sell!r})")
    check(any(x.startswith("BUY") and s0 in x and "9:35 AM" in x and "₹50,000" in x for x in tx), "buy shows time and amount")
    check(pg.locator("#logMore").count() == 0, "no Show all button for a short history")
    pg.click("#logToggle"); pg.wait_for_timeout(400)
    check(pg.locator(".txn").count() == 0, "tap again closes history")
    pg.click("#histMore"); pg.wait_for_timeout(500)
    heads = pg.locator(".day-head").all_inner_texts()
    check(len(heads) == 4 and pg.locator(".days .row").count() == 6, f"all days after tapping: {heads}")
    dates = [h.split(" · ")[1].split("\n")[0] for h in heads]
    check(heads[2].split(" · ")[0] not in ("Today", "Next trading day"), "older days labelled by weekday")
    old = pg.locator(f".days .table >> nth=2 >> .row:has-text('{s1}')").inner_text()
    check("1:05 PM" in old and "Sold" in old and "2:40 PM" in old, f"closed trade: bought + sold times ({old!r})")
    no_t = pg.locator(f".days .table >> nth=2 >> .row:has-text('{s2}')").inner_text()
    check("Bought" not in no_t and "Sold" not in no_t, "trade without saved times shows none")
    exp = pg.locator(".days .table >> nth=3 >> .row").inner_text()
    check("Bought" in exp and "Sold" in exp and "3:25 PM" in exp, f"date-only buy + time exit ({exp!r})")
    check("Hide previous history" in pg.inner_text("#histMore"), "button switches to Hide")
    pg.click("#histMore"); pg.wait_for_timeout(400)
    check(pg.locator(".days .row").count() == 3, "Hide collapses back")
    check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "record fits the phone")
    check(not errs, f"no JS errors in G: {errs[:3]}")
    pg.screenshot(path="/tmp/claude-0/-home-claude-stock-picks/cf2618a5-7247-5297-a420-2482a8ad95cb/scratchpad/record.png", full_page=True)
    ctx.close()

    # ---------------- E. layout: small phone, desktop, dark ----------------
    print("E. layout")
    for vp, dark in [((360, 780), False), ((1280, 900), True), ((768, 1024), False)]:
        scenario = default_scenario()
        ctx, pg, errs = new_page(b, at(10, 30), vp=vp, dark=dark,
                                 storage="localStorage.setItem('pf', JSON.stringify({v:1,start:20000,cash:9000,positions:[{id:1,sym:'%s',qty:5,buy:%s,time:Date.now(),sl:%s,t1:%s,t2:%s,setup:'x'}],closed:[],autoExit:true}));" % (order[1], picks[order[1]]["entry"], picks[order[1]]["sl"], picks[order[1]]["t1"], picks[order[1]]["t2"]))
        over = pg.evaluate("[...document.querySelectorAll('.lv,.card,.live,.levels,.card-top,.budget,.card-foot,.flow')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)")
        check(not over, f"no overflow at {vp}: {over[:4]}")
        hscroll = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        check(not hscroll, f"no horizontal page scroll at {vp}")
        tops = pg.evaluate("[...document.querySelectorAll('.card')].slice(0,3).map(c=>c.querySelector('.sym').getBoundingClientRect().top - c.getBoundingClientRect().top)")
        check(max(tops) - min(tops) < 2, f"card content top-aligned at {vp}: {tops}")
        pg.click("[data-tab=portfolio]"); pg.wait_for_timeout(500)
        hscroll = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        check(not hscroll, f"portfolio no horizontal scroll at {vp}")
        check(not errs, f"no JS errors at {vp}: {errs[:3]}")
        ctx.close()
    b.close()

print(f"\n{passes} passed, {len(fails)} failed")
for f in fails: print(" -", f)
sys.exit(1 if fails else 0)
