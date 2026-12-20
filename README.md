# Stock Picks: Daily NSE Screener

**Live:** https://stock-picks-85k.pages.dev

An Apple-style web app that shows **10–15 NSE stock setups every trading day**. Each setup has an entry, a stop loss, two targets and a time frame. It runs on free tools only: Yahoo Finance data, GitHub Actions and Cloudflare Pages.

> ⚠️ This is a rules-based screener for **education only**, not investment advice. Publishing buy/sell calls to the public in India requires SEBI Research Analyst registration.

## What it does

| Time (IST, Mon–Fri) | Scan | Output |
|---|---|---|
| 8:30 AM | **Pre-market**: scans the previous day's daily candles | `public/data/premarket.json` (up to 15 picks) |
| 9:37, 10:07, 10:37, 11:07 AM | **After open**: 15-minute Opening Range Breakout on 5-minute candles | `public/data/openmarket.json` (up to 10 picks) |
| 3:50 PM (backups 4:20, 5:45, 8:15) | **Track record + next day's picks**: checks whether each pick hit its target or stop loss | `public/data/history.json` |

GitHub can start scheduled runs 5–20 minutes late. You can also start a scan by hand: **Actions → Daily stock scan → Run workflow**.

### Setups (pre-market)
| Setup | Rule | Time frame | Stop loss | Targets |
|---|---|---|---|---|
| 20-Day Breakout | Close above the 20-day high, volume ≥ 1.5× average | Swing, 3–10 days | 1.2× ATR or chart support | 1:2, 1:3 |
| Momentum | Price > 20 EMA > 50 EMA, RSI 55–70, close near the day's high | BTST, 1–3 days | 1× ATR | 1:1.5, 1:2.5 |
| EMA Pullback | Uptrend, bounced off the 20 EMA, RSI 40–58 | Swing, 5–10 days | 1.3× ATR or support | 1:2, 1:3 |
| NR7 Squeeze | Narrowest range of the last 7 days, in an uptrend | Intraday | 0.6× ATR | 1:1, 1:2 |

Entry is **buy above the previous day's high**. Penny stocks (under ₹50) and illiquid stocks (under ₹5 Cr traded per day) are skipped. Picks are ranked by a 1–99 score.

### Setups (after open)
**Opening Range Breakout (ORB)**: the price breaks the 9:15–9:30 high, the stock is above its daily 20 EMA, the gap is under 3% and the range is narrower than 1× ATR. Stop loss is the range low. Targets are 1:1.5 and 1:2.5. Exit by 3:15 PM.

## Live prices & decisions (free)
`functions/api/quotes.js` is a Cloudflare Pages Function (free plan: 100,000 requests/day). It fetches live NSE prices from Yahoo Finance, cached for 20 seconds at the edge. During market hours the app refreshes every 30 seconds and shows one decision on each card:

| Status | Meaning |
|---|---|
| ⏳ Waiting | Price is below the entry |
| 🟢 Buy zone | Price just crossed the entry (within 0.5%) |
| ⚠️ Don't chase | Price is already more than 1% above the entry |
| 📈 In trade | Triggered, holding with the stop loss |
| 🎯 Target 1 / 🏆 Target 2 | Book profit |
| 🛑 Stop loss | Exit |
| 🕒 3:15 PM | Exit intraday positions |

**Alerts**: turn them on in the app to get a phone notification on Buy zone, Target, SL and 3:15 PM exit. Alerts only arrive while the app is open (in the background is fine). Yahoo prices can lag by a few seconds to a few minutes.

## Buyers vs Sellers
Each card shows **Buyers % / Sellers %** for today, estimated from 5-minute candles (`functions/api/flow.js`, free, cached 60 seconds): each candle's volume is split by where it closed inside its high-low range. It's an estimate of buying or selling pressure, not exact order counts, since market depth isn't available for free. The setup score (1–99) is still used for ranking and is shown in each stock's detail screen.

## My Trades (manual paper account)
A fixed **₹20,000** virtual wallet, saved on your phone:
- Tap any pick → **Paper Buy**, then choose the quantity (−/+, 25%, 50%, Max) at the live price
- Buy **any NSE stock** by typing its symbol
- Open positions show live price, ₹ and % P&L, and an SL → target bar, with a **Sell** button
- Optional auto-sell at SL, Target 2 or 3:15 PM (intraday), with an alert at Target 1
- Closed trades history; **Reset** returns you to ₹20,000

Picks re-sort live: 🟢 Buy zone first, then in trade, targets, waiting, don't chase, and 🛑 SL last.

## Paper trading (automatic model)
In **Track Record → Edit amounts**, set your total capital (default ₹20,000) and how many trades to hold at a time (default 4, so ₹5,000 each). Triggered picks are bought in score order. When all slots are busy, new picks are skipped until a trade closes:
- Each pick's detail sheet shows quantity, amount invested, max loss, profit at T1 and T2, and live ₹ P&L
- Track Record shows portfolio value, return %, booked and open P&L, and ₹ result per trade
- **Buy & sell history**: every buy and sell the auto account made, newest first, with date and time, quantity × price, amount invested and ₹ result. Tap it to open or close (8 latest, then *Show all*)
- Settings are saved on your phone. Figures are before brokerage and taxes.

## App features
- Apple-style design with light and dark mode, a segmented control, cards with sparklines and a bottom-sheet detail view
- **One-click install (PWA)**: a "Get App" button, an automatic install prompt on the first visit, and step-by-step instructions for iPhone
- Works offline (cached app shell) and refreshes data every 5 minutes
- Filters by time frame, CSV download, a link to the TradingView chart, and a live market-open status

## Setup (one time)
1. **Actions**: in the repo go to Settings → Actions → General → Workflow permissions and choose **Read and write**. Then open the Actions tab and run **Daily stock scan** once with `premarket`.
2. **Cloudflare Pages**: Workers & Pages → Create → Pages → connect this repo.
   - Framework preset: *None*
   - Build command: *(leave empty)*
   - Build output directory: `public`
   Every scan commits new data, so Cloudflare redeploys the site automatically.

## Run locally
```bash
pip install -r requirements.txt
python scripts/screener.py premarket          # real data
python scripts/screener.py premarket --demo   # sample data, no internet needed
cd public && python -m http.server 8000       # open http://localhost:8000
```

## Customise
- Stocks to scan: `scripts/stocks.txt` (one NSE symbol per line)
- Rules, stop-loss multipliers and targets: the `SETUPS` dictionary and `evaluate()` in `scripts/screener.py`
- Number of picks: `MAX_PICKS` and `MAX_ORB`

## Project structure
```
.github/workflows/scan.yml   scheduled scans (free GitHub Actions)
scripts/screener.py          screener + track record
scripts/stocks.txt           stock universe
public/                      website (deploy this folder)
  index.html, style.css, app.js, sw.js, manifest.json, icons/
  data/*.json                generated by the screener
```
