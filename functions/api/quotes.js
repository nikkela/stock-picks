// Live NSE prices for the app — Cloudflare Pages Function (free plan).
// GET /api/quotes?s=RELIANCE,TCS,INFY   (max 10 symbols per request)
// Each Yahoo response is cached at Cloudflare's edge for 20 seconds, so many
// visitors share the same fetch and we stay well inside free limits.

const MAX = 10;   // keep each request light for the free plan; the app sends batches
const OK = /^[A-Z0-9&\-]{1,20}$/;

async function quote(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym + ".NS")}?interval=1d&range=1d`;
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; StockPicks/1.0)", Accept: "application/json" },
      cf: { cacheTtl: 20, cacheEverything: true },
    });
    if (!r.ok) return { error: r.status };
    const j = await r.json();
    const res = j?.chart?.result?.[0];
    if (!res) return { error: "nodata" };
    const m = res.meta || {};
    const q = res.indicators?.quote?.[0] || {};
    return {
      price: m.regularMarketPrice ?? q.close?.[0] ?? null,
      prevClose: m.previousClose ?? m.chartPreviousClose ?? null,
      dayHigh: m.regularMarketDayHigh ?? q.high?.[0] ?? null,
      dayLow: m.regularMarketDayLow ?? q.low?.[0] ?? null,
      time: m.regularMarketTime ? m.regularMarketTime * 1000 : null,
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
  const out = await Promise.all(syms.map(async s => [s, await quote(s)]));
  return Response.json(
    { at: Date.now(), quotes: Object.fromEntries(out) },
    { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } }
  );
}
