// Live NSE prices for the app — Cloudflare Pages Function (free plan).
// GET /api/quotes?s=RELIANCE,TCS,INFY   (max 40 symbols)
// Each Yahoo response is cached at Cloudflare's edge for 20 seconds, so many
// visitors share the same fetch and we stay well inside free limits.

const MAX = 40;
const OK = /^[A-Z0-9&\-]{1,20}$/;

async function quote(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym + ".NS")}?interval=5m&range=1d`;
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
    const hi = (q.high || []).filter(v => v != null);
    const lo = (q.low || []).filter(v => v != null);
    const cl = (q.close || []).filter(v => v != null);
    return {
      price: m.regularMarketPrice ?? cl[cl.length - 1] ?? null,
      prevClose: m.chartPreviousClose ?? m.previousClose ?? null,
      dayHigh: m.regularMarketDayHigh ?? (hi.length ? Math.max(...hi) : null),
      dayLow: m.regularMarketDayLow ?? (lo.length ? Math.min(...lo) : null),
      time: m.regularMarketTime ? m.regularMarketTime * 1000 : null,
      spark: cl.slice(-60).map(v => Math.round(v * 100) / 100),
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
