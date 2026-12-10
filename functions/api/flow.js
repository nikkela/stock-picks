// Buying vs selling pressure for today — Cloudflare Pages Function (free plan).
// GET /api/flow?s=RELIANCE,TCS   (max 5 symbols per request)
//
// Exact buy/sell order counts (market depth) are not available from free sources,
// so this ESTIMATES pressure from today's 5-minute candles:
//   each candle's volume is split by where it closed inside its high-low range
//   (close near the high = mostly buying, close near the low = mostly selling).
// Cached at Cloudflare's edge for 60 seconds.

const MAX = 5;
const OK = /^[A-Z0-9&\-]{1,20}$/;

async function flow(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym + ".NS")}?interval=5m&range=1d`;
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StockPicks/1.0)", Accept: "application/json" },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    if (!r.ok) return { error: r.status };
    const j = await r.json();
    const res = j?.chart?.result?.[0];
    const q = res?.indicators?.quote?.[0];
    if (!q) return { error: "nodata" };
    const { high: H = [], low: L = [], close: C = [], volume: V = [] } = q;
    let buy = 0, sell = 0, n = 0;
    for (let i = 0; i < C.length; i++) {
      const h = H[i], l = L[i], c = C[i], v = V[i];
      if (h == null || l == null || c == null || !v) continue;
      const range = h - l;
      const share = range > 0 ? (c - l) / range : 0.5;
      buy += v * share; sell += v * (1 - share); n++;
    }
    const total = buy + sell;
    if (!total) return { error: "novolume" };
    const ts = res.timestamp || [];
    return {
      buyPct: Math.round((buy / total) * 100),
      volume: Math.round(total),
      candles: n,
      day: ts.length ? ts[ts.length - 1] * 1000 : null,
    };
  } catch (e) {
    return { error: "fetch" };
  }
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const syms = [...new Set((url.searchParams.get("s") || "")
    .split(",").map(s => s.trim().toUpperCase()).filter(s => OK.test(s)))].slice(0, MAX);
  if (!syms.length) return Response.json({ error: "pass ?s=SYMBOL,SYMBOL" }, { status: 400 });
  const out = await Promise.all(syms.map(async s => [s, await flow(s)]));
  return Response.json(
    { at: Date.now(), flow: Object.fromEntries(out) },
    { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } }
  );
}
