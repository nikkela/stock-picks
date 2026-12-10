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

## ⏳ Setup (you)
- [ ] Settings → Actions → General → Workflow permissions → **Read and write** → Save
- [ ] Actions → **Daily stock scan** → Run workflow → `premarket` (replaces the sample data)
- [ ] Cloudflare Pages: connect this repo, build command empty, output directory `public`
- [ ] Optional: add a custom domain in Cloudflare Pages

## 💡 Ideas for later
- [ ] Telegram / WhatsApp alert when new picks are published
- [ ] NSE holiday calendar (skip scans on holidays)
- [ ] Sector strength view (IT, Bank, Auto…)
- [ ] Short-sell setups for intraday
- [ ] Larger stock universe (Nifty 500)
- [ ] Backtest page: win rate of each setup over the last 1 year
