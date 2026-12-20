(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const inr = n => n == null ? "—" : "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = n => (n > 0 ? "+" : "") + Number(n).toFixed(2) + "%";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const state = { tab: "premarket", filter: "All", index: null, data: {} };

  /* ---------- paper trading settings ---------- */
  const rs = n => (n < 0 ? "−" : "") + "₹" + Math.abs(Math.round(n)).toLocaleString("en-IN");
  const rsSigned = n => (n > 0 ? "+" : "") + rs(n);
  // Total capital is split equally into a few trades at a time (default ₹20,000 → 4 × ₹5,000)
  const paper = { v: 2, capital: 20000, maxPos: 4 };
  try { const s = JSON.parse(localStorage.getItem("paper") || "{}"); if (s.v === 2) Object.assign(paper, s); } catch {}
  const perTrade = () => paper.capital / paper.maxPos;
  const savePaper = () => { try { localStorage.setItem("paper", JSON.stringify(paper)); } catch {} };
  const qtyFor = entry => Math.max(0, Math.floor(perTrade() / entry));
  const rupees = (entry, pnlPct) => qtyFor(entry) * entry * (pnlPct / 100);

  /* ---------- NSE trading days (weekends + holidays.js) ---------- */
  const HOLIDAYS = window.NSE_HOLIDAYS || {};
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const isTradingDay = d => d.getDay() % 6 !== 0 && !HOLIDAYS[ymd(d)];

  /* ---------- buy / sell timing ---------- */
  const fmtDT = ms => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  function held(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 60) return `${m} min`;
    if (m < 1440) return `${Math.floor(m / 60)} h ${m % 60} min`;
    const d = Math.floor(m / 1440); return `${d} day${d > 1 ? "s" : ""}`;
  }
  function addTradingDays(ds, n) {
    const d = new Date(ds + "T00:00:00");
    while (n > 0) { d.setDate(d.getDate() + 1); if (isTradingDay(d)) n--; }
    return d;
  }
  // When to buy and by when to sell, for a pick
  function timing(p, tradeDate) {
    const day = s => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    if (p.holdDays === 0) {
      const orb = p.setup === "orb";
      return {
        buy: orb ? "Right away, till 11:30 AM" : "9:30 AM – 11:30 AM",
        buyNote: "Only when price trades above the entry. Skip if it hasn't crossed by 11:30 AM.",
        sell: `${day(tradeDate)}, by 3:15 PM`,
        sellNote: "Same day — at Target 1/2, at stop loss, or 3:15 PM, whichever comes first.",
      };
    }
    const last = addTradingDays(tradeDate, p.holdDays);
    const lastStr = last.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    return {
      buy: `${day(tradeDate)}, 9:30 AM – 3:00 PM`,
      buyNote: "Only when price trades above the entry. If it doesn't cross today, it's still valid tomorrow.",
      sell: `By ${lastStr}, 3:15 PM`,
      sellNote: `Within ${p.holdDays} trading days — at Target 1/2 or stop loss; exit anyway on the last day.`,
    };
  }

  /* ---------- time & market status (IST) ---------- */
  function istNow() {
    const d = new Date();
    return new Date(d.getTime() + (d.getTimezoneOffset() + 330) * 60000);
  }
  function renderStatus() {
    const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
    let label = "Market Closed", open = false;
    if (HOLIDAYS[ymd(t)]) label = "Holiday · " + HOLIDAYS[ymd(t)];
    else if (isTradingDay(t)) {
      if (m >= 540 && m < 555) label = "Pre‑Open";
      else if (m >= 555 && m < 930) { label = "Market Open"; open = true; }
      else if (m < 540) label = "Opens 9:15 AM";
    }
    const el = $("#mktStatus");
    el.classList.toggle("open", open);
    $("b", el).textContent = label;
    $("#dateLine").textContent = t.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  }

  /* ---------- data ---------- */
  async function load(name) {
    if (state.data[name]) return state.data[name];
    try {
      const r = await fetch(`data/${name}.json?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) throw 0;
      return (state.data[name] = await r.json());
    } catch { return null; }
  }

  /* ---------- sparkline ---------- */
  function spark(values, up) {
    if (!values || values.length < 2) return "";
    const w = 300, h = 40, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const c = up ? "var(--green)" : "var(--red)";
    const id = "g" + Math.random().toString(36).slice(2, 8);
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".22"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${w} ${h} L0 ${h} Z" fill="url(#${id})"/>
      <path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  }

  /* ---------- index & sector tags ---------- */
  const INFO = window.STOCK_INFO || {};
  function tagsHTML(sym) {
    const i = INFO[sym]; if (!i) return "";
    return `<div class="tags">${i.n50 ? `<span class="tag n50">Nifty 50</span>` : ""}<span class="tag">${esc(i.sector)}</span></div>`;
  }
  // does a stock belong to the index tile the user tapped?
  function inIndex(sym, key) {
    const i = INFO[sym]; if (!i) return false;
    return key === "nifty" ? i.n50 : key === "psubank" ? i.psuBank : i.key === key;
  }

  /* ---------- market indices strip (Nifty, Sensex, sectors) ---------- */
  const ix = { list: [], at: 0, busy: false };
  const num = n => n == null ? "—" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function ixChart(x, up) {
    const v = x.spark || []; if (v.length < 2) return `<div class="ix-chart"></div>`;
    const w = 140, h = 34, all = x.prevClose != null ? [...v, x.prevClose] : v;
    const min = Math.min(...all), max = Math.max(...all), span = max - min || 1;
    const y = val => (h - 2 - ((val - min) / span) * (h - 4)).toFixed(1);
    const d = v.map((val, i) => (i ? "L" : "M") + ((i / (v.length - 1)) * w).toFixed(1) + " " + y(val)).join(" ");
    const c = up ? "var(--green)" : "var(--red)";
    return `<svg class="ix-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      ${x.prevClose != null ? `<line x1="0" x2="${w}" y1="${y(x.prevClose)}" y2="${y(x.prevClose)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" opacity=".7"/>` : ""}
      <path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function renderIndices() {
    const rows = ix.list.filter(x => x.price != null);
    $("#indices").hidden = !rows.length;
    if (!rows.length) return;
    const row = $("#ixRow"), keep = row.scrollLeft;
    row.innerHTML = rows.map(x => {
      const chg = x.prevClose ? x.price - x.prevClose : 0, up = chg >= 0, cp = x.prevClose ? chg / x.prevClose * 100 : 0;
      return `<button class="ix ${state.index === x.key ? "on" : ""}" data-ix="${esc(x.key)}" ${x.key === "sensex" ? "data-nofilter" : ""} aria-label="${esc(x.name)} ${num(x.price)}">
        <div class="ix-top"><span class="ix-name">${esc(x.name)}</span><span class="chg ${up ? "up" : "down"}">${pct(cp)}</span></div>
        <b class="ix-price">${num(x.price)}</b><small class="ix-pts ${up ? "up" : "down"}">${up ? "+" : "−"}${num(Math.abs(chg))}</small>
        ${ixChart(x, up)}
        <div class="ix-oc"><span>Open <b>${num(x.open)}</b></span><span>Prev close <b>${num(x.prevClose)}</b></span></div>
      </button>`;
    }).join("");
    row.scrollLeft = keep;
    $("#ixTime").textContent = (marketOpen() ? "● Live · " : "Last price · ") + new Date(ix.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    $("#ixTime").classList.toggle("on", marketOpen());
  }
  async function refreshIndices(force) {
    if (ix.busy || document.hidden || (!force && !marketOpen() && ix.at)) return;
    ix.busy = true;
    try {
      const r = await fetch("api/indices", { cache: "no-store" });
      const j = r.ok ? await r.json() : null;
      if (j?.indices) { ix.list = j.indices; ix.at = j.at; renderIndices(); }
    } catch {} finally { ix.busy = false; }
  }
  setInterval(() => marketOpen() && refreshIndices(), 30000);
  document.addEventListener("visibilitychange", () => !document.hidden && refreshIndices(true));
  $("#ixRow").addEventListener("click", e => {
    const b = e.target.closest(".ix"); if (!b || b.hasAttribute("data-nofilter")) return;
    const key = state.index === b.dataset.ix ? null : b.dataset.ix;
    if (state.tab !== "premarket" && state.tab !== "openmarket") $(".seg[data-tab=premarket]").click();
    state.index = key; renderIndices(); renderPicks(state.tab);
  });

  /* ---------- picks ---------- */
  const tfGroup = p => p.timeframe.split(" ·")[0];

  function card(p, i) {
    const up = p.changePct >= 0;
    return `<button class="card" style="animation-delay:${i * 40}ms" data-sym="${esc(p.symbol)}">
      <div class="card-top">
        <div><div class="sym">${esc(p.symbol)}</div><div class="setup">${esc(p.setupLabel)}</div>${tagsHTML(p.symbol)}</div>
        <div class="price" data-price="${esc(p.symbol)}"><b>${inr(p.ltp ?? p.prevClose)}</b><span class="chg ${up ? "up" : "down"}">${pct(p.changePct)}</span></div>
      </div>
      ${spark(p.spark, up)}
      <div class="levels">
        <div class="lv buy"><span>Buy above</span><b>${inr(p.entry)}</b></div>
        <div class="lv sl"><span>Stop loss</span><b>${inr(p.sl)}</b></div>
        <div class="lv tg"><span>Target 1</span><b>${inr(p.t1)}</b></div>
        <div class="lv tg"><span>Target 2</span><b>${inr(p.t2)}</b></div>
      </div>
      ${(() => { const own = pf.positions.filter(x => x.sym === p.symbol); if (!own.length) return ""; const q = own.reduce((s, x) => s + x.qty, 0), avg = own.reduce((s, x) => s + x.qty * x.buy, 0) / q; return `<div class="own">💼 You own <b>${q}</b> · bought at <b>${inr(avg)}</b></div>`; })()}
      <div class="live" data-live="${esc(p.symbol)}" hidden></div>
      <div class="card-foot">
        <span class="tf">${esc(p.timeframe)}</span>
        <div class="flow" data-flow="${esc(p.symbol)}">${flowHTML(flowData.map[p.symbol])}</div>
      </div>
    </button>`;
  }

  function renderChips(picks) {
    const groups = ["All", ...new Set(picks.map(tfGroup))];
    if (!groups.includes(state.filter)) state.filter = "All";
    $("#chips").innerHTML = groups.length > 2
      ? groups.map(g => `<button class="chip ${g === state.filter ? "on" : ""}" data-f="${esc(g)}">${esc(g)}</button>`).join("")
      : "";
  }

  async function renderPicks(kind) {
    const d = await load(kind);
    if (state.tab !== kind) return;
    $("#toolbar").hidden = false;
    const list = $("#list");
    $("#demoNote").hidden = !(d && d.demo);
    const pm = kind === "premarket" ? d : await load("premarket");
    if (pm?.market) {
      const m = pm.market, el = $("#mood");
      el.textContent = `${m.mood} · ${m.advancers}↑ ${m.decliners}↓`;
      el.className = "status mood " + (m.mood === "Bullish" ? "bull" : m.mood === "Bearish" ? "bear" : "");
    }
    // after-open picks are intraday: only valid on their own trading day
    const stale = kind === "openmarket" && d?.picks?.length && d.tradeDate !== todayIST();
    if (!d || !d.picks?.length || stale) {
      $("#chips").innerHTML = "";
      $("#meta").textContent = d?.generatedAt ? "Updated " + fmtTime(d.generatedAt) : "";
      list.innerHTML = `<div class="empty"><b>No picks yet</b>${
        kind === "openmarket" ? `After-open picks appear around 9:40 AM on trading days.${stale ? ` The last ones were for ${esc(fmtDate(d.tradeDate))} and are no longer valid.` : ""}` :
        d?.note || "Pre-market picks appear around 8:40 AM on trading days."}</div>`;
      return;
    }
    renderChips(d.picks);
    const picks = d.picks.filter(p => (state.filter === "All" || tfGroup(p) === state.filter) && (!state.index || inIndex(p.symbol, state.index)));
    const ixName = ix.list.find(x => x.key === state.index)?.name;
    const ixBar = state.index ? `<div class="ix-filter"><span>Showing <b>${esc(ixName || "index")}</b> stocks · ${picks.length} of ${d.picks.length}</span><button class="ghost-btn" id="ixClear">Show all</button></div>` : "";
    $("#meta").textContent = `${d.picks.length} picks from ${d.scanned} stocks · Updated ${fmtTime(d.generatedAt)}` +
      (d.basedOn ? ` · Based on ${fmtDate(d.basedOn)} close` : "");
    const fit = picks.filter(p => qtyFor(p.entry) > 0).length;
    list.innerHTML = ixBar + (state.index && !picks.length ? `<div class="empty"><b>No ${esc(ixName || "")} stocks in today's picks</b>Tap “Show all” to see every pick.</div>` : "") + `<div class="budget">💰 <b>${rs(paper.capital)}</b> → ${paper.maxPos} trades × ${rs(perTrade())}. Take the highest-score picks that reach <b>Buy zone</b> first; stop at ${paper.maxPos} open trades.${fit < picks.length ? ` ${picks.length - fit} pick(s) cost more than ${rs(perTrade())} per share.` : ""} <button class="ghost-btn" id="budgetEdit">Change</button></div>` + picks.map(card).join("");
    $("#budgetEdit").onclick = openPaperSheet;
    if ($("#ixClear")) $("#ixClear").onclick = () => { state.index = null; renderIndices(); renderPicks(state.tab); };
    applyLive();
    refreshLive();
    refreshFlow();
  }


  /* ---------- buying vs selling pressure (estimated from today's 5-min candles) ---------- */
  const flowData = { map: {}, at: 0, busy: false };
  function flowHTML(f) {
    if (!f || f.buyPct == null) return `<span class="flow-wait">Buyers / Sellers …</span>`;
    const b = f.buyPct, s = 100 - b;
    return `<div class="flow-lbl"><span class="up">Buyers ${b}%</span><span class="down">${s}% Sellers</span></div>
      <div class="flow-bar" title="Estimated from today's volume: candles closing near their high count as buying"><i style="width:${b}%"></i></div>`;
  }
  function applyFlow() {
    $$("[data-flow]").forEach(el => { const f = flowData.map[el.dataset.flow]; if (f) el.innerHTML = flowHTML(f); });
  }
  async function refreshFlow(force) {
    const today = todayIST();
    const syms = [...new Set([
      ...["premarket", "openmarket"].flatMap(k => state.data[k]?.picks?.map(p => p.symbol) || []),   // incl. tomorrow's picks: show today's pressure
      ...pf.positions.map(p => p.sym)])];
    if (flowData.busy || !syms.length || document.hidden) return;
    if (!force && !marketOpen() && flowData.at) return;
    flowData.busy = true;
    try {
      const batches = [];
      for (let i = 0; i < syms.length; i += 5) batches.push(syms.slice(i, i + 5));
      const res = await Promise.all(batches.map(b =>
        fetch(`api/flow?s=${encodeURIComponent(b.join(","))}`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)));
      for (const j of res) if (j?.flow) for (const [k, v] of Object.entries(j.flow)) if (v && v.buyPct != null) flowData.map[k] = v;
      flowData.at = Date.now();
      applyFlow();
    } catch {} finally { flowData.busy = false; }
  }
  setInterval(() => marketOpen() && refreshFlow(), 120000);
  document.addEventListener("visibilitychange", () => !document.hidden && refreshFlow(true));

  /* ---------- live prices & decisions ---------- */
  const live = { quotes: {}, at: 0, prev: {}, alerts: false, busy: false };
  try { live.alerts = localStorage.getItem("alerts") === "1" && "Notification" in window && Notification.permission === "granted"; } catch {}

  function marketOpen() {
    const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
    return isTradingDay(t) && m >= 555 && m < 930;
  }
  function nextOpen() {      // e.g. "Mon, 28 Dec, 9:15 AM"
    const t = istNow();
    if (!isTradingDay(t) || t.getHours() * 60 + t.getMinutes() >= 555) do t.setDate(t.getDate() + 1); while (!isTradingDay(t));
    return t.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) + ", 9:15 AM";
  }
  const closedMsg = () => {
    const h = HOLIDAYS[todayIST()];
    return `Market closed${h ? ` today for ${h}` : ""}. You can buy and sell again from ${nextOpen()}.`;
  };
  const todayIST = () => ymd(istNow());

  // Decide what to do with a pick from the live price + today's high/low
  function decide(p, q) {
    if (!q || q.price == null) return null;
    const price = q.price, hi = q.dayHigh ?? price, lo = q.dayLow ?? price;
    const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
    const intraday = p.holdDays === 0;
    const triggered = hi >= p.entry;
    const toTarget = Math.max(0, Math.min(100, ((price - p.sl) / (p.t2 - p.sl)) * 100));
    const pnl = ((price / p.entry) - 1) * 100;
    let s;
    if (!triggered) {
      const away = ((p.entry / price) - 1) * 100;
      s = price <= p.sl ? { k: "avoid", icon: "🚫", text: "Below stop loss — skip today", cls: "bad" }
        : { k: "wait", icon: "⏳", text: `Waiting · ${away.toFixed(2)}% below entry`, cls: "neutral" };
    } else if (price <= p.sl) {
      s = { k: "sl", icon: "🛑", text: "Stop loss hit — exit", cls: "bad" };
    } else if (hi >= p.t2) {
      s = { k: "t2", icon: "🏆", text: "Target 2 hit — book full profit", cls: "good" };
    } else if (hi >= p.t1) {
      s = { k: "t1", icon: "🎯", text: "Target 1 hit — book part, move SL to entry", cls: "good" };
    } else if (lo <= p.sl && price < p.entry) {
      s = { k: "sl", icon: "🛑", text: "Stop loss likely hit — exit", cls: "bad" };
    } else if (price >= p.entry && price <= p.entry * 1.005) {
      s = { k: "buy", icon: "🟢", text: "Buy zone — price just above entry", cls: "go" };
    } else if (price > p.entry * 1.01) {
      s = { k: "chase", icon: "⚠️", text: "Already moved — don't chase, wait for dip", cls: "warn" };
    } else if (price > p.entry) {
      s = { k: "active", icon: "📈", text: "In trade — hold with SL", cls: "go" };
    } else {
      s = { k: "weak", icon: "↘️", text: "Back below entry — hold only above SL", cls: "warn" };
    }
    if (intraday && triggered && m >= 915 && !["sl", "t2"].includes(s.k)) {
      s = m < 930 ? { k: "exit", icon: "🕒", text: "3:15 PM — exit intraday position", cls: "warn" }
                  : { k: "exit", icon: "🕒", text: "Day over — intraday trade closed", cls: "neutral" };
    }
    const own = pf.positions.filter(x => x.sym === p.symbol);
    const ownPnl = own.length ? own.reduce((sum, x) => sum + x.qty * (price - x.buy), 0) : null;
    return { ...s, price, pnl, triggered, toTarget, ownPnl, entry: p.entry, chg: q.prevClose ? ((price / q.prevClose) - 1) * 100 : null };
  }

  function liveHTML(d) {
    return `<div class="live-top"><span class="live-badge ${d.cls}">${d.icon} ${esc(d.text)}</span>
      ${d.triggered ? `<span class="live-pnl ${d.pnl >= 0 ? "up" : "down"}">${pct(d.pnl)}${d.ownPnl != null ? `<small>You ${rsSigned(d.ownPnl)}</small>` : ""}</span>` : ""}</div>
      <div class="bar" title="Stop loss → Target 2"><i style="width:${d.toTarget.toFixed(0)}%"></i></div>`;
  }

  // Buy first … don't-buy / SL last, shown under clear group headings (score order inside each group)
  const RANK = { buy: 0, active: 1, t1: 2, t2: 3, wait: 4, weak: 5, chase: 6, exit: 7, avoid: 8, sl: 9 };
  const GROUP = { buy: 0, active: 1, t1: 1, t2: 1, wait: 2, weak: 2, chase: 3, exit: 3, avoid: 3, sl: 3 };
  const GROUPS = [
    ["🟢 Buy now", "Price just crossed the entry — best time to buy", "go"],
    ["📈 In trade", "Already triggered — hold with stop loss if you bought", "active"],
    ["⏳ Wait", "Not at entry yet — buy only when it crosses", "wait"],
    ["🚫 Don't buy", "Moved too far, stop loss hit or day over", "stop"],
  ];
  function sortCards(picks) {
    const list = $("#list");
    const cards = $$(".card", list);
    if (!cards.length) return;
    const score = Object.fromEntries(picks.map((p, i) => [p.symbol, i]));
    const k = c => live.prev[state.tab + c.dataset.sym];
    if (!cards.some(c => k(c))) return;                       // no live data yet
    const rank = c => RANK[k(c)] ?? 4;
    cards.sort((x, y) => rank(x) - rank(y) || score[x.dataset.sym] - score[y.dataset.sym]);
    const sig = cards.map(c => c.dataset.sym + ":" + (GROUP[k(c)] ?? 2)).join();
    if (sig === list.dataset.sig && list.querySelector(".grp")) return;   // nothing changed
    list.dataset.sig = sig;
    $$(".grp", list).forEach(h => h.remove());
    const counts = [0, 0, 0, 0];
    cards.forEach(c => counts[GROUP[k(c)] ?? 2]++);
    let last = -1;
    cards.forEach(c => {
      const g = GROUP[k(c)] ?? 2;
      if (g !== last) {
        const [title, sub, cls] = GROUPS[g];
        const h = document.createElement("div");
        h.className = "grp grp-" + cls;
        h.innerHTML = `<b>${title}</b><span class="grp-n">${counts[g]}</span><small>${sub}</small>`;
        list.appendChild(h);
        last = g;
      }
      c.style.animation = "none";
      list.appendChild(c);
    });
    if (!counts[0]) {                                          // nothing to buy right now
      const h = document.createElement("div");
      h.className = "grp grp-go grp-empty";
      h.innerHTML = `<b>🟢 Buy now</b><span class="grp-n">0</span><small>No stock is in the buy zone right now — wait, cards move here automatically</small>`;
      list.insertBefore(h, list.querySelector(".grp"));
    }
  }

  function applyLive() {
    pfAutoExit();
    const lt = $("#liveTime");
    if (lt && live.at) lt.textContent = (marketOpen() ? "● Live · " : "Last price · ") + new Date(live.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" });
    if (state.tab === "portfolio") { renderPortfolio(); }
    if (state.tab === "history") { renderHistory(); return; }
    const d = state.data[state.tab];
    if (!d?.picks || d.tradeDate !== todayIST()) return;
    for (const p of d.picks) {
      const q = live.quotes[p.symbol];
      const res = decide(p, q);
      const el = document.querySelector(`[data-live="${CSS.escape(p.symbol)}"]`);
      const pr = document.querySelector(`[data-price="${CSS.escape(p.symbol)}"]`);
      if (!res) continue;
      if (el) { el.innerHTML = liveHTML(res); el.hidden = false; }
      if (pr && res.chg != null) pr.innerHTML = `<b>${inr(res.price)}</b><span class="chg ${res.chg >= 0 ? "up" : "down"}">${pct(res.chg)}</span>`;
      const key = state.tab + p.symbol, before = live.prev[key];
      if (before && before !== res.k && ["buy", "t1", "t2", "sl", "exit"].includes(res.k)) notify(p, res);
      live.prev[key] = res.k;
    }
    sortCards(d.picks);
  }

  async function refreshLive(force) {
    const today = todayIST();
    const pickSyms = ["premarket", "openmarket"].flatMap(k => state.data[k]?.tradeDate === today ? state.data[k].picks.map(p => p.symbol) : []);
    // Track Record tab: also price the trades the auto paper account is still holding
    const autoSyms = state.tab === "history" ? (state.data.history?.trades || []).filter(t => t.status === "open").map(t => t.symbol) : [];
    const syms = [...new Set([...pickSyms, ...autoSyms, ...pf.positions.map(p => p.sym)])];
    if (live.busy && force) live.again = true;           // asked mid-fetch (e.g. tab switch): run once more after
    if (live.busy || !syms.length || document.hidden) return;
    if (!force && !marketOpen() && live.at) return;      // after hours: fetch once only
    live.busy = true;
    try {
      const batches = [];
      for (let i = 0; i < syms.length; i += 8) batches.push(syms.slice(i, i + 8));
      const res = await Promise.all(batches.map(b =>
        fetch(`api/quotes?s=${encodeURIComponent(b.join(","))}`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)));
      for (const j of res) if (j?.quotes) { Object.assign(live.quotes, j.quotes); live.at = j.at; }
      applyLive();
    } catch {} finally { live.busy = false; if (live.again) { live.again = false; refreshLive(true); } }
  }
  setInterval(() => marketOpen() && refreshLive(), 30000);
  document.addEventListener("visibilitychange", () => !document.hidden && refreshLive(true));

  async function notify(p, res) {
    if (!live.alerts) return;
    const title = `${res.icon} ${p.symbol} — ${res.text.split(" — ")[0]}`;
    const body = `Price ${inr(res.price)} · Entry ${inr(p.entry)} · SL ${inr(p.sl)} · T1 ${inr(p.t1)}`;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification(title, { body, icon: "icons/icon-192.png", tag: p.symbol + res.k });
      else new Notification(title, { body, icon: "icons/icon-192.png" });
    } catch {}
  }
  function paintAlertBtn() {
    const b = $("#alertsBtn"); if (!b) return;
    b.classList.toggle("on", live.alerts);
    b.querySelector("span").textContent = live.alerts ? "Alerts on" : "Alerts";
  }
  $("#alertsBtn")?.addEventListener("click", async () => {
    if (!("Notification" in window)) { alertSheet("Alerts need the installed app. Tap Get App first, then turn on Alerts."); return; }
    if (live.alerts) { live.alerts = false; try { localStorage.setItem("alerts", "0"); } catch {} paintAlertBtn(); return; }
    const perm = await Notification.requestPermission();
    live.alerts = perm === "granted";
    try { localStorage.setItem("alerts", live.alerts ? "1" : "0"); } catch {}
    paintAlertBtn();
  });
  function alertSheet(msg, title = "Alerts") {
    $("#sheetBody").innerHTML = `<h2>${esc(title)}</h2><p class="sub">${esc(msg)}</p><button class="link" id="closeSheet">OK</button>`;
    $("#closeSheet").onclick = closeSheets; openSheet($("#sheet"));
  }
  paintAlertBtn();


  /* ---------- my paper account (manual buy / sell) ---------- */
  const PF_START = 20000;
  const pf = { v: 1, start: PF_START, cash: PF_START, positions: [], closed: [], autoExit: true };
  try { const s = JSON.parse(localStorage.getItem("pf") || "{}"); if (s.v === 1) Object.assign(pf, s); } catch {}
  const savePf = () => { try { localStorage.setItem("pf", JSON.stringify(pf)); } catch {} };
  const ltp = sym => live.quotes[sym]?.price;

  async function getQuote(sym) {
    try {
      const r = await fetch(`api/quotes?s=${encodeURIComponent(sym)}`, { cache: "no-store" });
      const j = await r.json(); const q = j.quotes?.[sym];
      if (q && q.price != null) { live.quotes[sym] = q; live.at = j.at; return q; }
    } catch {}
    return null;
  }

  async function openBuySheet(sym, pick) {
    sym = String(sym || "").trim().toUpperCase().replace(/\.NS$/, "");
    if (!/^[A-Z0-9&\-]{1,20}$/.test(sym)) return alertSheet("Enter a valid NSE symbol, e.g. RELIANCE, TCS, SBIN.");
    $("#sheetBody").innerHTML = `<h2>${esc(sym)}</h2><p class="sub">Getting live price…</p>`;
    openSheet($("#sheet"));
    const q = await getQuote(sym);
    if (!q) { $("#sheetBody").innerHTML = `<h2>${esc(sym)}</h2><p class="sub">Couldn't find a price for this symbol. Check the NSE symbol and try again.</p><button class="link" id="closeSheet">OK</button>`; $("#closeSheet").onclick = closeSheets; return; }
    const price = q.price;
    const maxQty = Math.floor(pf.cash / price);
    let qty = Math.min(maxQty, Math.max(1, Math.floor(Math.min(pf.cash, perTrade()) / price)));
    let sl = pick?.sl ?? null, t1 = pick?.t1 ?? null, t2 = pick?.t2 ?? null;
    let levelNote = "";
    if (pick && (price <= sl || price >= t2)) {      // auto-exit would fire instantly: don't attach levels
      levelNote = price <= sl ? `⚠️ Price is already below the stop loss ${inr(sl)} — this pick is not valid today.` : `⚠️ Price is already above Target 2 ${inr(t2)} — the move is over.`;
      sl = t1 = t2 = null;
    }
    const draw = () => {
      $("#bQty").textContent = qty;
      $("#bCost").textContent = inr(qty * price);
      $("#bLeft").textContent = rs(pf.cash - qty * price);
      $("#bRisk").textContent = sl ? rs(qty * (sl - price)) : "—";
      $("#bGo").disabled = qty < 1 || !marketOpen();
    };
    $("#sheetBody").innerHTML = `
      <h2>Paper Buy · ${esc(sym)}</h2>
      <p class="sub">${marketOpen() ? "● Live price" : "Market closed · last price"} <b style="color:var(--text)">${inr(price)}</b></p>
      ${maxQty < 1 ? `<p class="note">Not enough paper cash. Available ${rs(pf.cash)}; one share costs ${inr(price)}.</p>` : `
      <div class="stepper"><button id="bMinus" aria-label="Less">−</button><div><span>Quantity</span><b id="bQty"></b></div><button id="bPlus" aria-label="More">+</button></div>
      <div class="presets" style="justify-content:center">${[[0.25, "25%"], [0.5, "50%"], [1, "Max"]].map(([f, l]) => `<button class="chip" data-f="${f}">${l}</button>`).join("")}</div>
      <div class="paper-grid">
        <div><span>Cost</span><b id="bCost"></b></div>
        <div><span>Cash left</span><b id="bLeft"></b></div>
        <div><span>Risk to SL</span><b class="down" id="bRisk"></b></div>
      </div>
      ${levelNote ? `<p class="note">${levelNote} No auto stop loss / target will be set.</p>` : pick ? `<p class="tip">Auto exit at SL ${inr(sl)} or Target 2 ${inr(t2)} · alert at Target 1 ${inr(t1)}${pick.holdDays === 0 ? " · intraday: auto exit 3:15 PM" : ""}</p>` : `<p class="tip">No SL/target for a manual pick. Sell from My Trades during market hours.</p>`}
      <button class="primary buy-btn" id="bGo">${marketOpen() ? `Buy ${esc(sym)}` : "Market closed"}</button>${marketOpen() ? "" : `<p class="note">${closedMsg()}</p>`}`}
      <button class="link" id="closeSheet">Cancel</button>`;
    $("#closeSheet").onclick = closeSheets;
    if (maxQty < 1) return;
    $("#bMinus").onclick = () => { qty = Math.max(1, qty - 1); draw(); };
    $("#bPlus").onclick = () => { qty = Math.min(maxQty, qty + 1); draw(); };
    $$(".presets .chip", $("#sheetBody")).forEach(c => c.onclick = () => { qty = Math.max(1, Math.floor(maxQty * Number(c.dataset.f))); draw(); });
    draw();
    let done = false;
    $("#bGo").onclick = () => {
      if (!marketOpen()) return alertSheet(closedMsg(), "Market closed");      // sheet may have been opened before the close
      if (done || qty < 1 || qty * price > pf.cash + 0.01) return;
      done = true; $("#bGo").disabled = true;
      pf.cash -= qty * price;
      pf.positions.push({ id: Date.now(), sym, qty, buy: price, time: Date.now(), sl, t1, t2, intraday: pick?.holdDays === 0, setup: pick?.setupLabel || "Manual", t1Alerted: false,
        sellBy: pick ? timing(pick, todayIST()).sell : null });
      pf.cash = Math.round(pf.cash * 100) / 100;
      savePf(); closeSheets();
      toast(`Bought ${qty} ${sym} @ ${inr(price)}`);
      if (state.tab === "portfolio") renderPortfolio(); else if (state.tab !== "history") renderPicks(state.tab);
    };
  }

  // sell all shares of a position, or only `qty` of them (the rest stay open)
  function sellPosition(id, price, reason, qty) {
    const i = pf.positions.findIndex(p => p.id === id); if (i < 0) return;
    const p = pf.positions[i];
    const n = Math.max(1, Math.min(p.qty, Math.floor(qty ?? p.qty))), all = n === p.qty;
    if (all) pf.positions.splice(i, 1); else p.qty -= n;
    pf.cash = Math.round((pf.cash + n * price) * 100) / 100;
    const pnl = n * (price - p.buy);
    pf.closed.unshift({ ...p, qty: n, sell: price, sellTime: Date.now(), pnl, reason });
    pf.closed = pf.closed.slice(0, 200);
    savePf();
    toast(`${reason === "Manual" ? `Sold ${n}${all ? "" : ` of ${n + p.qty}`}` : reason}: ${p.sym} ${rsSigned(pnl)}`);
    if (live.alerts && reason !== "Manual") notify({ symbol: p.sym, entry: p.buy, sl: p.sl, t1: p.t1 }, { icon: pnl >= 0 ? "🎯" : "🛑", text: `${reason} — paper sold ${n} @ ${inr(price)}`, price });
  }

  // Sell sheet: choose how many shares, or sell all
  async function openSellSheet(id) {
    const closed = () => { renderPortfolio(); alertSheet(closedMsg(), "Market closed"); };
    let p = pf.positions.find(x => x.id === id); if (!p) return;
    if (!marketOpen()) return closed();
    $("#sheetBody").innerHTML = `<h2>Sell · ${esc(p.sym)}</h2><p class="sub">Getting live price…</p>`;
    openSheet($("#sheet"));
    const q = await getQuote(p.sym);
    p = pf.positions.find(x => x.id === id); if (!p) return closeSheets();   // auto-sold meanwhile
    if (!marketOpen()) return closed();
    const price = q?.price ?? ltp(p.sym) ?? p.buy, own = p.qty;
    let qty = own;
    $("#sheetBody").innerHTML = `
      <h2>Sell · ${esc(p.sym)}</h2>
      <p class="sub">● Live price <b style="color:var(--text)">${inr(price)}</b> · you own ${own} at ${inr(p.buy)}</p>
      <div class="stepper"><button id="sMinus" aria-label="Less">−</button><div><span>Shares to sell</span><b id="sQty"></b></div><button id="sPlus" aria-label="More">+</button></div>
      <div class="presets" style="justify-content:center">${[[0.25, "25%"], [0.5, "50%"], [0.75, "75%"], [1, "All"]].map(([f, l]) => `<button class="chip" data-f="${f}">${l}</button>`).join("")}</div>
      <div class="paper-grid">
        <div><span>You get</span><b id="sGet"></b></div>
        <div><span>Profit / loss</span><b id="sPnl"></b></div>
        <div><span>Shares left</span><b id="sLeft"></b></div>
      </div>
      <button class="primary danger" id="sGo"></button>
      <button class="primary secondary" id="sAll">Sell all ${own} shares</button>
      <button class="link" id="closeSheet">Cancel</button>`;
    const draw = () => {
      const pnl = qty * (price - p.buy);
      $("#sQty").textContent = qty;
      $("#sGet").textContent = rs(qty * price);
      $("#sPnl").textContent = rsSigned(pnl); $("#sPnl").className = pnl >= 0 ? "up" : "down";
      $("#sLeft").textContent = own - qty;
      $("#sGo").textContent = qty === own ? `Sell all ${own} shares` : `Sell ${qty} of ${own} shares`;
      $("#sAll").hidden = qty === own;
      $$(".presets .chip", $("#sheetBody")).forEach(c => c.classList.toggle("on", Math.max(1, Math.floor(own * Number(c.dataset.f))) === qty));
    };
    $("#closeSheet").onclick = closeSheets;
    $("#sMinus").onclick = () => { qty = Math.max(1, qty - 1); draw(); };
    $("#sPlus").onclick = () => { qty = Math.min(own, qty + 1); draw(); };
    $$(".presets .chip", $("#sheetBody")).forEach(c => c.onclick = () => { qty = Math.max(1, Math.floor(own * Number(c.dataset.f))); draw(); });
    let done = false;
    const sell = n => {
      if (done) return;
      if (!marketOpen()) return closed();                       // sheet left open past 3:30 PM
      const cur = pf.positions.find(x => x.id === id);
      if (!cur) { closeSheets(); return renderPortfolio(); }      // auto-sold while the sheet was open
      done = true;
      sellPosition(id, price, "Manual", Math.min(n, cur.qty));
      closeSheets(); renderPortfolio();
    };
    $("#sGo").onclick = () => sell(qty);
    $("#sAll").onclick = () => sell(own);
    draw();
  }

  function pfAutoExit() {
    if (!pf.autoExit || !marketOpen()) return;
    const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
    for (const p of [...pf.positions]) {
      const q = live.quotes[p.sym]; if (!q || q.price == null) continue;
      if (p.sl && q.price <= p.sl) sellPosition(p.id, q.price, "Stop loss hit");
      else if (p.t2 && q.price >= p.t2) sellPosition(p.id, q.price, "Target 2 hit");
      else if (p.intraday && m >= 915) sellPosition(p.id, q.price, "3:15 PM exit");
      else if (p.t1 && q.price >= p.t1 && !p.t1Alerted) { p.t1Alerted = true; savePf(); toast(`🎯 ${p.sym} reached Target 1`); }
    }
  }

  function renderPortfolio() {
    if (state.tab !== "portfolio") return;
    const inp = $("#buySym"), typed = inp?.value || "", hadFocus = inp && document.activeElement === inp;
    $("#toolbar").hidden = true; $("#demoNote").hidden = true;
    $("#meta").textContent = pf.positions.length ? "Prices refresh every 30 sec in market hours" : "";
    let invested = 0, value = 0;
    const rows = pf.positions.map(p => {
      const px = ltp(p.sym) ?? p.buy, v = p.qty * px, pl = v - p.qty * p.buy, plp = (px / p.buy - 1) * 100;
      invested += p.qty * p.buy; value += v;
      const range = p.sl && p.t2 ? Math.max(0, Math.min(100, (px - p.sl) / (p.t2 - p.sl) * 100)) : null;
      return `<div class="pos">
        <div class="card-top"><div><div class="sym">${esc(p.sym)}</div><div class="setup">${esc(p.setup)}</div>${tagsHTML(p.sym)}</div>
          <div class="price"><span class="pl-big ${pl >= 0 ? "up" : "down"}">${rsSigned(pl)}</span><span class="chg ${pl >= 0 ? "up" : "down"}">${pct(plp)}</span></div></div>
        <div class="pos-grid">
          <div><span>Buy price</span><b>${inr(p.buy)}</b></div>
          <div><span>Live price</span><b class="${px >= p.buy ? "up" : "down"}">${inr(px)}</b></div>
          <div><span>Qty</span><b>${p.qty}</b></div>
          <div><span>Invested</span><b>${rs(p.qty * p.buy)}</b></div>
          <div><span>Value now</span><b>${rs(v)}</b></div>
          <div><span>Stop loss</span><b class="down">${p.sl ? inr(p.sl) : "—"}</b></div>
        </div>
        <div class="times">
          <div><span>🟢 Bought</span><b>${fmtDT(p.time)}</b></div>
          <div><span>⏱ Held</span><b>${held(Date.now() - p.time)}</b></div>
          <div><span>🔴 Sell by</span><b>${p.sellBy ? esc(p.sellBy) : "Your choice"}</b></div>
        </div>
        ${range != null ? `<div class="bar"><i style="width:${range.toFixed(0)}%"></i></div><div class="pos-lv"><span>SL ${inr(p.sl)}</span><span>T1 ${inr(p.t1)}</span><span>T2 ${inr(p.t2)}</span></div>` : ""}
        <div class="flow" data-flow="${esc(p.sym)}" style="margin-top:12px">${flowHTML(flowData.map[p.sym])}</div>
        <button class="sell-btn" data-sell="${p.id}" ${marketOpen() ? "" : "disabled"}>${marketOpen() ? `Sell · ${p.qty} share${p.qty > 1 ? "s" : ""} @ ${inr(px)}` : `Market closed · opens ${nextOpen()}`}</button></div>`;
    }).join("");
    const total = pf.cash + value, ret = (total / pf.start - 1) * 100;
    const booked = pf.closed.reduce((s, c) => s + c.pnl, 0);
    const hist = pf.closed.slice(0, 50).map(c => `<div class="row row-closed"><div><b>${esc(c.sym)}</b><small>${c.qty} × ${inr(c.buy)} → ${inr(c.sell)}</small></div>
      <div><small>🟢 ${fmtDT(c.time)}</small><small>🔴 ${fmtDT(c.sellTime)}</small><small>⏱ ${held(c.sellTime - c.time)} · ${esc(c.reason)}</small></div>
      <div style="text-align:right"><span class="badge ${c.pnl >= 0 ? "b-win" : "b-loss"}">${rsSigned(c.pnl)}</span></div></div>`).join("");
    $("#list").innerHTML = `
      <div class="paper">
        <div class="paper-head"><span>💼 My paper account</span><button class="ghost-btn" id="pfReset">Reset</button></div>
        <div class="paper-big">${rs(total)}<small class="${ret >= 0 ? "up" : "down"}">${pct(ret)}</small></div>
        <div class="paper-sub">Started with ${rs(pf.start)} virtual money</div>
        <div class="paper-grid">
          <div><span>Cash</span><b>${rs(pf.cash)}</b></div>
          <div><span>Open P&amp;L</span><b class="${value - invested >= 0 ? "up" : "down"}">${rsSigned(value - invested)}</b></div>
          <div><span>Booked P&amp;L</span><b class="${booked >= 0 ? "up" : "down"}">${rsSigned(booked)}</b></div>
        </div>
        <form class="buy-any" id="buyAny"><input id="buySym" placeholder="Buy any NSE stock, e.g. SBIN" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="pill-btn" type="submit">Buy</button></form>
        <label class="toggle"><input type="checkbox" id="pfAuto" ${pf.autoExit ? "checked" : ""}> Auto-sell at SL / Target 2 / 3:15 PM (for picks)</label>
      </div>
      <h3 class="sec">Open positions ${pf.positions.length ? `<span>${pf.positions.length}</span>` : ""}</h3>
      ${rows || `<div class="empty"><b>No open trades</b>Tap a pick, then <b>Paper Buy</b> — or type any stock above.</div>`}
      ${hist ? `<h3 class="sec">Closed trades</h3><div class="table">${hist}</div>` : ""}`;
    if (typed) $("#buySym").value = typed;
    if (hadFocus) { const i = $("#buySym"); i.focus(); i.setSelectionRange(typed.length, typed.length); }
    $("#buyAny").onsubmit = e => { e.preventDefault(); const v = $("#buySym").value; $("#buySym").value = ""; openBuySheet(v); };
    $("#pfAuto").onchange = e => { pf.autoExit = e.target.checked; savePf(); };
    $$("[data-sell]").forEach(b => b.onclick = () => openSellSheet(Number(b.dataset.sell)));
    $("#pfReset").onclick = () => {
      $("#sheetBody").innerHTML = `<h2>Reset paper account?</h2><p class="sub">All paper positions and history will be cleared and cash set back to ${rs(PF_START)}.</p>
        <button class="primary danger" id="pfYes">Reset to ${rs(PF_START)}</button><button class="link" id="closeSheet">Cancel</button>`;
      $("#closeSheet").onclick = closeSheets;
      $("#pfYes").onclick = () => { Object.assign(pf, { cash: PF_START, start: PF_START, positions: [], closed: [] }); savePf(); closeSheets(); renderPortfolio(); };
      openSheet($("#sheet"));
    };
  }

  function toast(msg) {
    let t = $("#toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.remove("show"), 2600);
  }

  /* ---------- track record ---------- */
  const STATUS = {
    target2: ["Target 2 hit", "b-win"], target1: ["Target 1 hit", "b-win"], sl: ["SL hit", "b-loss"],
    open: ["Open", "b-open"], pending: ["Waiting", "b-none"], not_triggered: ["Not triggered", "b-none"],
    expired: ["Time exit", "b-open"],
  };
  async function renderHistory() {
    const d = await load("history");
    if (state.tab !== "history") return;
    $("#toolbar").hidden = true;
    $("#demoNote").hidden = true;
    const list = $("#list");
    if (!d || !d.trades?.length) {
      $("#meta").textContent = "";
      list.innerHTML = `<div class="empty"><b>No history yet</b>Results are tracked automatically every trading day after 3:50 PM.</div>`;
      return;
    }
    const s = d.summary || {};
    $("#meta").textContent = s.updatedAt ? "Updated " + fmtTime(s.updatedAt) : "";
    // paper trading: capital split into maxPos slots; a slot stays busy until the trade closes
    let realised = 0, openPnl = 0, taken = 0, skipped = 0;
    const addDays = (ds, n) => { const d = new Date(ds + "T00:00:00"); while (n > 0) { d.setDate(d.getDate() + 1); if (isTradingDay(d)) n--; } return ymd(d); };
    let busy = [];
    for (const t of d.trades) {
      t._paper = null;
      // open trades: value at the live price; until it loads, use the last evening's result
      t._px = t.status === "open" ? ltp(t.symbol) ?? null : null;
      t._pct = t._px != null ? (t._px / t.entry - 1) * 100 : t.pnlPct;
      if (!t.triggered || t.pnlPct == null) continue;
      busy = busy.filter(end => end >= t.date);
      const q = qtyFor(t.entry);
      if (!q) { t._paper = "price"; continue; }
      if (busy.length >= paper.maxPos) { t._paper = "skip"; skipped++; continue; }
      busy.push(t.status === "open" ? "9999-12-31" : addDays(t.date, Math.max((t.daysOpen || 1) - 1, 0)));
      const r = q * t.entry * (t._pct / 100);
      t._paper = r; taken++;
      if (t.status === "open") openPnl += r; else realised += r;
    }
    const now = paper.capital + realised + openPnl;
    const ret = ((now / paper.capital) - 1) * 100;
    // order: bought (open first, then closed) → skipped → waiting → not triggered; newest first inside
    const grpOf = t => typeof t._paper === "number" ? (t.status === "open" ? 0 : 1) : t._paper === "skip" ? 2 : t.status === "pending" ? 3 : 4;
    const ordered = d.trades.map((t, i) => ({ t, i })).sort((x, y) => grpOf(x.t) - grpOf(y.t) || y.t.date.localeCompare(x.t.date) || x.i - y.i).map(x => x.t);
    // when the trade was bought, and when it was sold or must be sold by
    const fmtWhen = s => { const [dd, tt] = String(s).split(" "); if (!tt) return fmtDate(dd); const [h, m] = tt.split(":").map(Number);
      return `${fmtDate(dd)}, ${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
    const timesHTML = t => {
      if (!t.triggered) return "";
      const buy = t.boughtAt ? `<span>🟢 Bought <b>${esc(fmtWhen(t.boughtAt))}</b></span>` : "";
      const sell = t.soldAt ? `<span>🔴 Sold <b>${esc(fmtWhen(t.soldAt))}</b></span>`
        : t.status === "open" ? `<span>🔴 Sell by <b>${esc(timing(t, t.date).sell.replace(/^By /, ""))}</b></span>` : "";
      return buy || sell ? `<div class="row-times">${buy}${sell}</div>` : "";
    };
    const row = t => {
      const [lbl, cls] = STATUS[t.status] || [t.status, "b-none"];
      const q = qtyFor(t.entry);
      const bought = typeof t._paper === "number";
      const money = bought ? " · " + rsSigned(t._paper) : t._paper === "skip" ? " · skipped (no cash)" : t._paper === "price" ? " · share too costly" : "";
      const p = t._pct == null ? "" : `<small class="${t._pct >= 0 ? "up" : "down"}">${pct(t._pct)}${money}</small>`;
      return `<div class="row${bought ? " row-bought" : ""}"><div><b>${bought ? "💼 " : ""}${esc(t.symbol)}</b><small>${esc(t.setup)}</small></div>
        <div><small>${fmtDate(t.date)}${bought ? ` · Qty ${q}` : ""}</small>${inr(t.entry)}</div>
        <div style="text-align:right"><span class="badge ${cls}">${lbl}</span>${p}</div>${timesHTML(t)}</div>`;
    };
    // latest picks (today / next trading day) on top; older days behind a button
    const today = todayIST();
    const latestDate = d.trades.reduce((m, t) => t.date > m ? t.date : m, "");
    const isTop = t => today <= latestDate ? t.date >= today : t.date === latestDate;
    const byDay = list => [...new Set(list.map(t => t.date))].sort().reverse().map(day => {
      const ts = list.filter(t => t.date === day), nb = ts.filter(t => typeof t._paper === "number").length;
      const when = day === today ? "Today" : day > today ? "Next trading day" : new Date(day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short" });
      return `<h4 class="day-head"><span>${when} · ${fmtDate(day)}</span><span>${ts.length} pick${ts.length > 1 ? "s" : ""}${nb ? ` · ${nb} bought` : ""}</span></h4><div class="table">${ts.map(row).join("")}</div>`;
    }).join("");
    const top = ordered.filter(isTop), prev = ordered.filter(t => !isTop(t));
    const oldest = prev.reduce((m, t) => !m || t.date < m ? t.date : m, "");
    const rows = byDay(top) + (prev.length ? `
      <button class="more-btn" id="histMore" aria-expanded="${state.histAll ? "true" : "false"}">${state.histAll ? "Hide previous history" : `Show previous history · ${prev.length} picks since ${fmtDate(oldest)}`}</button>
      ${state.histAll ? byDay(prev) : ""}` : "");
    // shares held by the ₹ account right now
    const holding = d.trades.filter(t => typeof t._paper === "number" && t.status === "open");
    const holdRows = holding.map(t => {
      const q = qtyFor(t.entry), amt = q * t.entry, v = t._paper;
      return `<div class="hold"><div><b>${esc(t.symbol)}</b><small>${q} × ${inr(t.entry)}</small><small>${rs(amt)} invested</small></div>
        <div><small>${t._px != null ? (marketOpen() ? "Live price" : "Last price") : "Last update"}</small><b>${inr(t._px ?? t.entry * (1 + t.pnlPct / 100))}</b><small>${rs(amt + v)} now</small></div>
        <div style="text-align:right"><small>${pct(t._pct)}</small><b class="${v >= 0 ? "up" : "down"}">${rsSigned(v)}</b></div>${timesHTML(t)}</div>`;
    }).join("");
    // auto account history: every buy and sell, newest first
    const txns = [];
    for (const t of d.trades) {
      if (typeof t._paper !== "number") continue;
      const q = qtyFor(t.entry);
      txns.push({ side: "buy", when: t.boughtAt || t.date, t, q, price: t.entry });
      if (t.status !== "open") txns.push({ side: "sell", when: t.soldAt || t.date, t, q, price: t.entry * (1 + t.pnlPct / 100), pnl: t._paper });
    }
    txns.sort((a, b) => String(b.when).localeCompare(String(a.when)) || (a.side === "sell" ? -1 : 1));
    const LOG_N = 8;
    const txnRow = x => {
      const [lbl] = STATUS[x.t.status] || [x.t.status];
      const right = x.side === "buy" ? `<b>${rs(x.q * x.price)}</b><small>invested</small>`
        : `<b class="${x.pnl >= 0 ? "up" : "down"}">${rsSigned(x.pnl)}</b><small>${esc(lbl)}</small>`;
      return `<div class="txn"><span class="txn-side ${x.side}">${x.side === "buy" ? "BUY" : "SELL"}</span>
        <div><b>${esc(x.t.symbol)}</b><small>${esc(fmtWhen(x.when))}</small></div>
        <div><small>${x.q} × ${inr(x.price)}</small></div>
        <div style="text-align:right">${right}</div></div>`;
    };
    const logHTML = txns.length ? `
        <button class="txn-toggle" id="logToggle" aria-expanded="${state.logOpen ? "true" : "false"}">
          <span>🧾 Auto Buy &amp; Sell History</span><span>${txns.filter(x => x.side === "buy").length} buys · ${txns.filter(x => x.side === "sell").length} sells <i class="chev">›</i></span></button>
        ${state.logOpen ? `${(state.logAll ? txns : txns.slice(0, LOG_N)).map(txnRow).join("")}
        ${txns.length > LOG_N ? `<button class="more-btn txn-more" id="logMore">${state.logAll ? "Show less" : `Show all ${txns.length} entries`}</button>` : ""}` : ""}` : "";
    const invested = holding.reduce((sum, t) => sum + qtyFor(t.entry) * t.entry, 0);
    list.innerHTML = `<div class="paper">
        <div class="paper-head"><span>📒 Auto paper account</span><button class="ghost-btn" id="paperEdit">Edit amounts</button></div>
        <div class="paper-big">${rs(now)}<small class="${ret >= 0 ? "up" : "down"}">${pct(ret)}</small></div>
        <div class="paper-sub">Started with ${rs(paper.capital)} · ${paper.maxPos} trades at a time × ${rs(perTrade())}</div>
        <div class="hold-head"><span>💼 Shares bought now (${holding.length}/${paper.maxPos})</span><span>${rs(invested)} invested · ${rs(Math.max(0, paper.capital + realised - invested))} cash</span></div>
        ${holdRows || `<p class="paper-note" style="margin-top:6px">No shares held right now — picks are bought automatically when they cross their entry.</p>`}
        <div class="paper-grid">
          <div><span>Booked P&amp;L</span><b class="${realised >= 0 ? "up" : "down"}">${rsSigned(realised)}</b></div>
          <div><span>Open P&amp;L</span><b class="${openPnl >= 0 ? "up" : "down"}">${rsSigned(openPnl)}</b></div>
          <div><span>Trades taken</span><b>${taken}${skipped ? `<small style="font-size:12px;color:var(--muted);font-weight:500"> · ${skipped} skipped</small>` : ""}</b></div>
        </div>
        <p class="paper-note">Automatic, separate from My Trades. Picks that cross their entry are bought with ${rs(perTrade())} each, highest score first; when all ${paper.maxPos} slots are full, new picks are skipped. ${marketOpen() ? "Prices refresh every 30 sec." : "Market closed: showing last prices."} New buys and exits are recorded after market close. Before brokerage and taxes.</p>
      </div>
      <div class="stats">
        <div class="stat"><span>Win rate</span><b>${s.winRate == null ? "—" : s.winRate + "%"}</b></div>
        <div class="stat"><span>Closed trades</span><b>${s.closed ?? 0}</b></div>
        <div class="stat"><span>Avg. result</span><b class="${(s.avgPnl ?? 0) >= 0 ? "up" : "down"}">${s.avgPnl == null ? "—" : pct(s.avgPnl)}</b></div>
        <div class="stat"><span>Total tracked</span><b>${s.total ?? 0}</b></div>
      </div>${logHTML ? `<div class="txn-card">${logHTML}</div>` : ""}<h3 class="sec">Picks <span>💼 = bought by auto account</span></h3><div class="days">${rows}</div>`;
    $("#paperEdit").onclick = openPaperSheet;
    if ($("#logToggle")) $("#logToggle").onclick = () => { state.logOpen = !state.logOpen; if (!state.logOpen) state.logAll = false; renderHistory(); };
    if ($("#logMore")) $("#logMore").onclick = () => { state.logAll = !state.logAll; renderHistory(); };
    if ($("#histMore")) $("#histMore").onclick = () => {
      state.histAll = !state.histAll; renderHistory();
      if (!state.histAll) $("#histMore")?.scrollIntoView({ block: "center" });
    };
  }

  function openPaperSheet() {
    $("#sheetBody").innerHTML = `
      <h2>Paper trading</h2>
      <p class="sub">Practise with virtual money before using real money. Nothing is really bought.</p>
      <label class="field"><span>Starting capital (₹)</span><input id="pCap" type="number" inputmode="numeric" min="1000" step="1000" value="${paper.capital}"></label>
      <label class="field"><span>Trades at a time</span></label>
      <div class="presets" id="pPos">${[2, 3, 4, 5].map(v => `<button class="chip ${v === paper.maxPos ? "on" : ""}" data-v="${v}">${v}</button>`).join("")}</div>
      <p class="tip" id="pPer"></p>
      <button class="primary" id="pSave">Save</button>
      <button class="link" id="closeSheet">Cancel</button>`;
    let pos = paper.maxPos;
    const showPer = () => { const cap = Math.max(1000, Number($("#pCap").value) || 20000); $("#pPer").textContent = `${rs(cap / pos)} per trade · fewer trades = bigger quantity per stock`; };
    $$("#pPos .chip").forEach(c => c.onclick = () => { pos = Number(c.dataset.v); $$("#pPos .chip").forEach(x => x.classList.toggle("on", x === c)); showPer(); });
    $("#pCap").oninput = showPer; showPer();
    $("#pSave").onclick = () => {
      paper.capital = Math.max(1000, Number($("#pCap").value) || 20000); paper.maxPos = pos; savePaper();
      closeSheets(); render();
    };
    $("#closeSheet").onclick = closeSheets;
    openSheet($("#sheet"));
  }

  function fmtTime(iso) { try { return new Date(iso).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }); } catch { return iso; } }
  function fmtDate(s) { try { return new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }); } catch { return s; } }

  function render() {
    $("#list").innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    if (state.tab === "portfolio") { renderPortfolio(); refreshLive(true); refreshFlow(true); }
    else if (state.tab === "history") renderHistory().then(() => refreshLive(true));
    else renderPicks(state.tab);
  }

  /* ---------- tabs ---------- */
  $$(".seg").forEach((b, i) => b.addEventListener("click", () => {
    $$(".seg").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
    $(".seg-glider").style.transform = `translateX(${i * 100}%)`;
    state.tab = b.dataset.tab; state.filter = "All"; state.index = null; renderIndices();
    render();
  }));
  $("#chips").addEventListener("click", e => {
    const c = e.target.closest(".chip"); if (!c) return;
    state.filter = c.dataset.f; renderPicks(state.tab);
  });

  /* ---------- detail sheet ---------- */
  const backdrop = $("#backdrop");
  function openSheet(el) { backdrop.classList.add("show"); el.classList.add("show"); }
  function closeSheets() { backdrop.classList.remove("show"); $$(".sheet").forEach(s => s.classList.remove("show")); }
  backdrop.addEventListener("click", closeSheets);
  document.addEventListener("keydown", e => e.key === "Escape" && closeSheets());

  $("#list").addEventListener("click", e => {
    const c = e.target.closest(".card"); if (!c) return;
    const p = state.data[state.tab]?.picks.find(x => x.symbol === c.dataset.sym); if (!p) return;
    const g = v => ((v / p.entry - 1) * 100).toFixed(1) + "%";
    $("#sheetBody").innerHTML = `
      <h2 id="sheetTitle">${esc(p.symbol)}</h2>
      <p class="sub">${esc(p.setupLabel)} · ${esc(p.timeframe)}</p>${tagsHTML(p.symbol)}
      ${(() => { const r = state.data[state.tab]?.tradeDate === todayIST() && decide(p, live.quotes[p.symbol]); return r ? `<div class="live sheet-live">${liveHTML(r)}<p class="tip" style="margin:8px 0 0">Live price ${inr(r.price)} · updates every 30 sec in market hours</p></div>` : ""; })()}
      ${spark(p.spark, p.changePct >= 0)}
      <div class="ladder">
        <div><span>🎯 Target 2</span><b class="up">${inr(p.t2)}<em>+${g(p.t2)}</em></b></div>
        <div><span>🎯 Target 1</span><b class="up">${inr(p.t1)}<em>+${g(p.t1)}</em></b></div>
        <div><span>🟦 Buy above</span><b style="color:var(--blue)">${inr(p.entry)}</b></div>
        <div><span>🛑 Stop loss</span><b class="down">${inr(p.sl)}<em>−${p.riskPct}%</em></b></div>
      </div>
      ${(() => { const tm = timing(p, state.data[state.tab]?.tradeDate || todayIST()); return `<div class="when">
        <div><span>🟢 When to buy</span><b>${esc(tm.buy)}</b><small>${esc(tm.buyNote)}</small></div>
        <div><span>🔴 When to sell</span><b>${esc(tm.sell)}</b><small>${esc(tm.sellNote)}</small></div>
      </div>`; })()}
      <div class="flow sheet-flow" data-flow="${esc(p.symbol)}">${flowHTML(flowData.map[p.symbol])}</div>
      <p class="tip" style="margin-top:4px">Buyers / Sellers is estimated from today's trading volume, not exact order counts.</p>
      <div class="kv kv4">
        <div><span>Score</span><b>${p.score}</b></div>
        <div><span>Risk:Reward</span><b>${esc(p.rr)}</b></div>
        <div><span>RSI</span><b>${p.rsi}</b></div>
        <div><span>Volume</span><b>${p.volRatio}×</b></div>
      </div>
      <h3 style="margin:18px 0 0;font-size:17px">Why this stock</h3>
      <ul class="why">${p.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
      <p class="tip">Buy only if price trades above the entry level. Book part profit at Target 1 and move stop loss to cost. ${p.holdDays === 0 ? "Exit by 3:15 PM if no target or SL hits." : `Exit if no target within ${p.holdDays} trading days.`}</p>
      ${(() => { const own = pf.positions.filter(x => x.sym === p.symbol); if (!own.length) return ""; const q = own.reduce((s, x) => s + x.qty, 0), avg = own.reduce((s, x) => s + x.qty * x.buy, 0) / q, px = ltp(p.symbol) ?? avg; return `<div class="own" style="margin-top:14px">💼 You own <b>${q}</b> · bought at <b>${inr(avg)}</b> · now ${inr(px)} · <span class="${px >= avg ? "up" : "down"}">${rsSigned(q * (px - avg))}</span></div>`; })()}
      <button class="primary buy-btn" id="sheetPaperBuy">📒 Paper Buy · ${rs(pf.cash)} cash</button>
      <button class="primary secondary" onclick="window.open('https://www.tradingview.com/chart/?symbol=NSE:${encodeURIComponent(p.symbol)}','_blank')">Open Chart</button>
      <button class="link" id="closeSheet">Done</button>`;
    $("#closeSheet").onclick = closeSheets;
    $("#sheetPaperBuy").onclick = () => openBuySheet(p.symbol, p);
    openSheet($("#sheet"));
  });

  /* ---------- CSV download ---------- */
  $("#downloadCsv").addEventListener("click", () => {
    const d = state.data[state.tab]; if (!d?.picks?.length) return;
    const head = ["Symbol", "Setup", "Timeframe", "Buy above", "Stop loss", "Target 1", "Target 2", "Score", "Reasons"];
    const rows = d.picks.map(p => [p.symbol, p.setupLabel, p.timeframe, p.entry, p.sl, p.t1, p.t2, p.score, p.reasons.join("; ")]);
    const csv = [head, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `stock-picks-${state.tab}-${d.tradeDate || "today"}.csv`;
    a.click();
  });

  /* ---------- one-click install (PWA) ---------- */
  let deferred = null;
  const isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installBtn = $("#installBtn");
  const seen = () => { try { return localStorage.getItem("installSeen"); } catch { return null; } };
  const markSeen = () => { try { localStorage.setItem("installSeen", "1"); } catch {} };

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); deferred = e;
    installBtn.hidden = false;
    if (!seen()) setTimeout(() => openSheet($("#installSheet")), 1500);
  });
  if (isIOS && !isStandalone) {
    installBtn.hidden = false;
    $("#iosSteps").hidden = false;
    $("#installText").textContent = "Add it to your Home Screen in 3 quick steps.";
    $("#installNow").textContent = "Got it";
    if (!seen()) setTimeout(() => openSheet($("#installSheet")), 1500);
  }
  installBtn.addEventListener("click", () => deferred ? doInstall() : openSheet($("#installSheet")));
  $("#installNow").addEventListener("click", () => deferred ? doInstall() : (markSeen(), closeSheets()));
  $("#installLater").addEventListener("click", () => { markSeen(); closeSheets(); });
  async function doInstall() {
    closeSheets(); markSeen();
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === "accepted") installBtn.hidden = true;
    deferred = null;
  }
  window.addEventListener("appinstalled", () => { installBtn.hidden = true; closeSheets(); });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  /* ---------- start ---------- */
  renderStatus(); setInterval(renderStatus, 30000);
  refreshIndices(true);
  // open "After Open" tab automatically during market hours once picks exist
  const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
  render();
  if (m >= 580 && m < 930 && isTradingDay(t)) {
    load("openmarket").then(d => { if (d?.picks?.length && d.tradeDate === todayIST() && state.tab === "premarket") $$(".seg")[1].click(); });
  }
  // refresh data every 5 minutes while open
  setInterval(() => { state.data = {}; render(); }, 300000);
})();
