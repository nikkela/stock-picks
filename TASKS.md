# Tasks

## ✅ Done
- [x] Stock list: about 110 liquid NSE stocks (`scripts/stocks.txt`)
- [x] Pre-market screener: 20-Day Breakout, Momentum, EMA Pullback, NR7 Squeeze
- [x] Entry (buy above), stop loss (ATR / support), Target 1 and Target 2, time frame, score (1–99)
- [x] Market mood: advancers/decliners, % of stocks above the 50 EMA
- [x] After-open screener: 15-minute Opening Range Breakout (ORB)
- [x] Track record: target/SL hit, win rate, average result
- [x] GitHub Actions schedule: 8:30 AM, 9:37 AM and 3:50 PM IST, Mon–Fri
- [x] Apple-style web app: cards, sparklines, detail sheet, dark mode
- [x] One-click install (PWA) with iPhone Add to Home Screen steps
- [x] CSV download, TradingView chart link, live market status
- [x] Offline support (service worker)
- [x] Educational disclaimer
- [x] Live prices (Cloudflare Pages Function, free) refreshed every 30 seconds in market hours
- [x] Live decision on each card: Waiting / Buy zone / Don't chase / In trade / T1 / T2 / SL / 3:15 exit
- [x] Phone alerts on Buy zone, targets, SL and intraday exit
- [x] Paper trading: ₹20,000 default, split into 2–5 trades at a time, skips when no cash; qty, max loss, ₹ at T1/T2, live ₹ P&L, portfolio value
- [x] Buy/sell timing: "When to buy / When to sell" on each pick; bought / held / sell-by on positions; buy & sell time on closed trades
- [x] Buyers vs Sellers % bar on cards, positions and detail (replaces score ring; score moved to detail)
- [x] Live sorting: Buy zone first, don't-buy / SL last
- [x] My Trades: ₹20,000 paper wallet, buy any stock, choose qty, sell, auto-exit at SL/T2/3:15
- [x] After-open scan repeated at 9:37, 10:07, 10:37 and 11:07 AM
- [x] Auto paper account: Buy & sell history list (what was bought/sold, when, qty × price, ₹ result)

## ✅ Tested & fixed (10 Dec)
- [x] Track record: replays 5-min candles so a low BEFORE entry isn't counted as SL (after-open picks were always "SL hit")
- [x] Entry candle: dip while price climbs to entry no longer counts as SL
- [x] "Buy any stock" box no longer clears while typing
- [x] Double-tap Buy can't buy twice; buying a pick already below SL / above T2 warns and sets no auto-exit
- [x] "You own" badge shows right after buying; card ₹ P&L shows only your own position
- [x] Removed the model "Paper trade" box from the stock sheet
- [x] Intraday status after market close shows "Day over"
- [x] Tests: 13 screener tests (tests/test_screener.py, run by GitHub on every change) + 60-check app test (tests/e2e_app.py)

## ✅ Setup
- [x] GitHub Actions saving scan results (works through the workflow's own permissions)
- [x] First real pre-market scan (109 stocks scanned)
- [x] Cloudflare Pages project `stock-picks`, live at https://stock-picks-85k.pages.dev

## ⏳ Optional
- [x] Give Cloudflare's GitHub app access to this repo so every scan auto-updates the site:
      github.com/settings/installations → Cloudflare Workers and Pages → Configure →
      Repository access → add `stock-picks` → Save
- [ ] Optional: add a custom domain in Cloudflare Pages

## 💡 Ideas for later
- [ ] Telegram / WhatsApp alert when new picks are published
- [x] NSE holiday calendar (`public/holidays.js`, used by app and scans)
- [ ] Add the remaining 2027 NSE holidays once the official circular is out
- [x] Live index strip (Nifty, Sensex, sectors) + Nifty 50 / sector tags on stocks (`public/stocks-info.js`)
- [ ] Short-sell setups for intraday
- [ ] Larger stock universe (Nifty 500)
- [ ] Backtest page: win rate of each setup over the last 1 year
