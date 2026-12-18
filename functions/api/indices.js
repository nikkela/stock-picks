// Live market indices for the strip at the top of the app — Cloudflare Pages Function (free plan).
// GET /api/indices  ->  { at, indices: [{ key, name, price, prevClose, open, high, low, time, spark }] }
// One fixed list, so the whole response is shared by every visitor; each Yahoo
// call is cached at Cloudflare's edge for 30 seconds.

const INDICES = [
  ["nifty", "Nifty 50", "^NSEI"],
  ["sensex", "Sensex", "^BSESN"],
  ["bank", "Bank Nifty", "^NSEBANK"],
  ["fin", "Fin Service", "NIFTY_FIN_SERVICE.NS"],
  ["it", "Nifty IT", "^CNXIT"],
  ["metal", "Nifty Metal", "^CNXMETAL"],
  ["auto", "Nifty Auto", "^CNXAUTO"],
  ["pharma", "Nifty Pharma", "^CNXPHARMA"],
  ["fmcg", "Nifty FMCG", "^CNXFMCG"],
  ["energy", "Nifty Energy", "^CNXENERGY"],
  ["psubank", "PSU Bank", "^CNXPSUBANK"],
  ["realty", "Nifty Realty", "^CNXREALTY"],
];

async function index([key, name, sym]) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=5m&range=1d`;
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StockPicks/1.0)", Accept: "application/json" },
      cf: { cacheTtl: 30, cacheEverything: true },
    });
    if (!r.ok) return { key, name, error: r.status };
    const res = (await r.json())?.chart?.result?.[0];
    if (!res) return { key, name, error: "nodata" };
    const m = res.meta || {}, q = res.indicators?.quote?.[0] || {};
    const closes = (q.close || []).filter(v => v != null);
    const round = v => v == null ? null : Math.round(v * 100) / 100;
    return {
      key, name,
      price: round(m.regularMarketPrice ?? closes.at(-1)),
      prevClose: round(m.previousClose ?? m.chartPreviousClose),
      open: round((q.open || []).find(v => v != null)),
      high: round(m.regularMarketDayHigh), low: round(m.regularMarketDayLow),
      time: m.regularMarketTime ? m.regularMarketTime * 1000 : null,
      spark: closes.map(round),
    };
  } catch {
    return { key, name, error: "fetch" };
  }
}

export async function onRequestGet() {
  const indices = await Promise.all(INDICES.map(index));
  return Response.json({ at: Date.now(), indices },
    { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}
