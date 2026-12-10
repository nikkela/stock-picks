(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const inr = n => n == null ? "—" : "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = n => (n > 0 ? "+" : "") + Number(n).toFixed(2) + "%";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const state = { tab: "premarket", filter: "All", data: {} };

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

  /* ---------- time & market status (IST) ---------- */
  function istNow() {
    const d = new Date();
    return new Date(d.getTime() + (d.getTimezoneOffset() + 330) * 60000);
  }
  function renderStatus() {
    const t = istNow(), day = t.getDay(), m = t.getHours() * 60 + t.getMinutes();
    let label = "Market Closed", open = false;
    if (day > 0 && day < 6) {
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

  /* ---------- picks ---------- */
  const tfGroup = p => p.timeframe.split(" ·")[0];

  function card(p, i) {
    const up = p.changePct >= 0;
    return `<button class="card" style="animation-delay:${i * 40}ms" data-sym="${esc(p.symbol)}">
      <div class="card-top">
        <div><div class="sym">${esc(p.symbol)}</div><div class="setup">${esc(p.setupLabel)}</div></div>
        <div class="price" data-price="${esc(p.symbol)}"><b>${inr(p.ltp ?? p.prevClose)}</b><span class="chg ${up ? "up" : "down"}">${pct(p.changePct)}</span></div>
      </div>
      ${spark(p.spark, up)}
      <div class="levels">
        <div class="lv buy"><span>Buy above</span><b>${inr(p.entry)}</b></div>
        <div class="lv sl"><span>Stop loss</span><b>${inr(p.sl)}</b></div>
        <div class="lv tg"><span>Target 1</span><b>${inr(p.t1)}</b></div>
        <div class="lv tg"><span>Target 2</span><b>${inr(p.t2)}</b></div>
      </div>
      <div class="live" data-live="${esc(p.symbol)}" hidden></div>
      <div class="card-foot">
        <span class="tf">${esc(p.timeframe)}</span>
        <span class="score"><span class="ring" style="--p:${p.score}"></span>${p.score}</span>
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
    if (!d || !d.picks?.length) {
      $("#chips").innerHTML = "";
      $("#meta").textContent = d?.generatedAt ? "Updated " + fmtTime(d.generatedAt) : "";
      list.innerHTML = `<div class="empty"><b>No picks yet</b>${
        kind === "openmarket" ? "After-open picks appear around 9:40 AM on trading days." :
        d?.note || "Pre-market picks appear around 8:40 AM on trading days."}</div>`;
      return;
    }
    renderChips(d.picks);
    const picks = d.picks.filter(p => state.filter === "All" || tfGroup(p) === state.filter);
    $("#meta").textContent = `${d.picks.length} picks from ${d.scanned} stocks · Updated ${fmtTime(d.generatedAt)}` +
      (d.basedOn ? ` · Based on ${fmtDate(d.basedOn)} close` : "");
    const fit = picks.filter(p => qtyFor(p.entry) > 0).length;
    list.innerHTML = `<div class="budget">💰 <b>${rs(paper.capital)}</b> → ${paper.maxPos} trades × ${rs(perTrade())}. Take the highest-score picks that reach <b>Buy zone</b> first; stop at ${paper.maxPos} open trades.${fit < picks.length ? ` ${picks.length - fit} pick(s) cost more than ${rs(perTrade())} per share.` : ""} <button class="ghost-btn" id="budgetEdit">Change</button></div>` + picks.map(card).join("");
    $("#budgetEdit").onclick = openPaperSheet;
    applyLive();
    refreshLive();
  }


  /* ---------- live prices & decisions ---------- */
  const live = { quotes: {}, at: 0, prev: {}, alerts: false, busy: false };
  try { live.alerts = localStorage.getItem("alerts") === "1" && "Notification" in window && Notification.permission === "granted"; } catch {}

  function marketOpen() {
    const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
    return t.getDay() > 0 && t.getDay() < 6 && m >= 555 && m < 930;
  }
  const todayIST = () => { const t = istNow(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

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
      s = { k: "exit", icon: "🕒", text: "3:15 PM — exit intraday position", cls: "warn" };
    }
    return { ...s, price, pnl, triggered, toTarget, qty: qtyFor(p.entry), entry: p.entry, chg: q.prevClose ? ((price / q.prevClose) - 1) * 100 : null };
  }

  function liveHTML(d) {
    return `<div class="live-top"><span class="live-badge ${d.cls}">${d.icon} ${esc(d.text)}</span>
      ${d.triggered ? `<span class="live-pnl ${d.pnl >= 0 ? "up" : "down"}">${pct(d.pnl)}${d.qty ? `<small>${rsSigned(d.qty * (d.price - d.entry))}</small>` : ""}</span>` : ""}</div>
      <div class="bar" title="Stop loss → Target 2"><i style="width:${d.toTarget.toFixed(0)}%"></i></div>`;
  }

  function applyLive() {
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
    const lt = $("#liveTime");
    if (lt && live.at) lt.textContent = (marketOpen() ? "● Live · " : "Last price · ") + new Date(live.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" });
  }

  async function refreshLive(force) {
    const d = state.data[state.tab];
    if (live.busy || !d?.picks?.length || d.tradeDate !== todayIST() || document.hidden) return;
    if (!force && !marketOpen() && live.at) return;      // after hours: fetch once only
    live.busy = true;
    try {
      const syms = [...new Set([...(state.data.premarket?.picks || []), ...(state.data.openmarket?.picks || [])].map(p => p.symbol))];
      const batches = [];
      for (let i = 0; i < syms.length; i += 8) batches.push(syms.slice(i, i + 8));
      const res = await Promise.all(batches.map(b =>
        fetch(`api/quotes?s=${encodeURIComponent(b.join(","))}`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null)));
      for (const j of res) if (j?.quotes) { Object.assign(live.quotes, j.quotes); live.at = j.at; }
      applyLive();
    } catch {} finally { live.busy = false; }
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
  function alertSheet(msg) {
    $("#sheetBody").innerHTML = `<h2>Alerts</h2><p class="sub">${esc(msg)}</p><button class="link" id="closeSheet">OK</button>`;
    $("#closeSheet").onclick = closeSheets; openSheet($("#sheet"));
  }
  paintAlertBtn();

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
    const addDays = (ds, n) => { const d = new Date(ds + "T00:00:00"); while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n--; } return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    let busy = [];
    for (const t of d.trades) {
      t._paper = null;
      if (!t.triggered || t.pnlPct == null) continue;
      busy = busy.filter(end => end >= t.date);
      const q = qtyFor(t.entry);
      if (!q) { t._paper = "price"; continue; }
      if (busy.length >= paper.maxPos) { t._paper = "skip"; skipped++; continue; }
      busy.push(t.status === "open" ? "9999-12-31" : addDays(t.date, Math.max((t.daysOpen || 1) - 1, 0)));
      const r = q * t.entry * (t.pnlPct / 100);
      t._paper = r; taken++;
      if (t.status === "open") openPnl += r; else realised += r;
    }
    const now = paper.capital + realised + openPnl;
    const ret = ((now / paper.capital) - 1) * 100;
    const rows = [...d.trades].reverse().slice(0, 120).map(t => {
      const [lbl, cls] = STATUS[t.status] || [t.status, "b-none"];
      const q = qtyFor(t.entry);
      const money = typeof t._paper === "number" ? " · " + rsSigned(t._paper) : t._paper === "skip" ? " · skipped (no cash)" : t._paper === "price" ? " · share too costly" : "";
      const p = t.pnlPct == null ? "" : `<small class="${t.pnlPct >= 0 ? "up" : "down"}">${pct(t.pnlPct)}${money}</small>`;
      return `<div class="row"><div><b>${esc(t.symbol)}</b><small>${esc(t.setup)}</small></div>
        <div><small>${fmtDate(t.date)} · Qty ${q}</small>${inr(t.entry)}</div>
        <div style="text-align:right"><span class="badge ${cls}">${lbl}</span>${p}</div></div>`;
    }).join("");
    list.innerHTML = `<div class="paper">
        <div class="paper-head"><span>📒 Paper trading</span><button class="ghost-btn" id="paperEdit">Edit amounts</button></div>
        <div class="paper-big">${rs(now)}<small class="${ret >= 0 ? "up" : "down"}">${pct(ret)}</small></div>
        <div class="paper-sub">Started with ${rs(paper.capital)} · ${paper.maxPos} trades at a time × ${rs(perTrade())}</div>
        <div class="paper-grid">
          <div><span>Booked P&amp;L</span><b class="${realised >= 0 ? "up" : "down"}">${rsSigned(realised)}</b></div>
          <div><span>Open P&amp;L</span><b class="${openPnl >= 0 ? "up" : "down"}">${rsSigned(openPnl)}</b></div>
          <div><span>Trades taken</span><b>${taken}${skipped ? `<small style="font-size:12px;color:var(--muted);font-weight:500"> · ${skipped} skipped</small>` : ""}</b></div>
        </div>
        <p class="paper-note">Virtual money only. Each triggered pick buys about ${rs(perTrade())} of shares, highest score first. When all ${paper.maxPos} slots are busy, new picks are skipped until a trade closes. Before brokerage and taxes.</p>
      </div>
      <div class="stats">
        <div class="stat"><span>Win rate</span><b>${s.winRate == null ? "—" : s.winRate + "%"}</b></div>
        <div class="stat"><span>Closed trades</span><b>${s.closed ?? 0}</b></div>
        <div class="stat"><span>Avg. result</span><b class="${(s.avgPnl ?? 0) >= 0 ? "up" : "down"}">${s.avgPnl == null ? "—" : pct(s.avgPnl)}</b></div>
        <div class="stat"><span>Total tracked</span><b>${s.total ?? 0}</b></div>
      </div><div class="table">${rows}</div>`;
    $("#paperEdit").onclick = openPaperSheet;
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
    state.tab === "history" ? renderHistory() : renderPicks(state.tab);
  }

  /* ---------- tabs ---------- */
  $$(".seg").forEach((b, i) => b.addEventListener("click", () => {
    $$(".seg").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
    $(".seg-glider").style.transform = `translateX(${i * 100}%)`;
    state.tab = b.dataset.tab; state.filter = "All";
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
      <p class="sub">${esc(p.setupLabel)} · ${esc(p.timeframe)}</p>
      ${(() => { const r = state.data[state.tab]?.tradeDate === todayIST() && decide(p, live.quotes[p.symbol]); return r ? `<div class="live sheet-live">${liveHTML(r)}<p class="tip" style="margin:8px 0 0">Live price ${inr(r.price)} · updates every 30 sec in market hours</p></div>` : ""; })()}
      ${spark(p.spark, p.changePct >= 0)}
      <div class="ladder">
        <div><span>🎯 Target 2</span><b class="up">${inr(p.t2)}<em>+${g(p.t2)}</em></b></div>
        <div><span>🎯 Target 1</span><b class="up">${inr(p.t1)}<em>+${g(p.t1)}</em></b></div>
        <div><span>🟦 Buy above</span><b style="color:var(--blue)">${inr(p.entry)}</b></div>
        <div><span>🛑 Stop loss</span><b class="down">${inr(p.sl)}<em>−${p.riskPct}%</em></b></div>
      </div>
      ${(() => { const q = qtyFor(p.entry); return q ? `<div class="paper-trade">
        <div class="paper-head"><span>📒 Paper trade · ${rs(perTrade())}</span><button class="ghost-btn" id="sheetPaperEdit">Edit</button></div>
        <div class="paper-grid">
          <div><span>Qty</span><b>${q}</b></div>
          <div><span>Invest</span><b>${rs(q * p.entry)}</b></div>
          <div><span>Max loss</span><b class="down">${rs(q * (p.sl - p.entry))}</b></div>
          <div><span>At T1</span><b class="up">${rsSigned(q * (p.t1 - p.entry))}</b></div>
          <div><span>At T2</span><b class="up">${rsSigned(q * (p.t2 - p.entry))}</b></div>
          <div><span>Live P&amp;L</span><b id="sheetLivePnl">—</b></div>
        </div></div>` : `<p class="tip">Paper amount ${rs(perTrade())} is less than 1 share (${inr(p.entry)}).</p>`; })()}
      <div class="kv">
        <div><span>Risk:Reward</span><b>${esc(p.rr)}</b></div>
        <div><span>RSI</span><b>${p.rsi}</b></div>
        <div><span>Volume</span><b>${p.volRatio}×</b></div>
      </div>
      <h3 style="margin:18px 0 0;font-size:17px">Why this stock</h3>
      <ul class="why">${p.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
      <p class="tip">Buy only if price trades above the entry level. Book part profit at Target 1 and move stop loss to cost. ${p.holdDays === 0 ? "Exit by 3:15 PM if no target or SL hits." : `Exit if no target within ${p.holdDays} trading days.`}</p>
      <button class="primary" onclick="window.open('https://www.tradingview.com/chart/?symbol=NSE:${encodeURIComponent(p.symbol)}','_blank')">Open Chart</button>
      <button class="link" id="closeSheet">Done</button>`;
    $("#closeSheet").onclick = closeSheets;
    const spe = $("#sheetPaperEdit"); if (spe) spe.onclick = openPaperSheet;
    const lr = state.data[state.tab]?.tradeDate === todayIST() && decide(p, live.quotes[p.symbol]);
    const lp = $("#sheetLivePnl");
    if (lp && lr && lr.triggered) { const v = qtyFor(p.entry) * (lr.price - p.entry); lp.textContent = rsSigned(v); lp.className = v >= 0 ? "up" : "down"; }
    else if (lp) lp.textContent = "Not bought";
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
  // open "After Open" tab automatically during market hours once picks exist
  const t = istNow(), m = t.getHours() * 60 + t.getMinutes();
  render();
  if (m >= 580 && m < 930 && t.getDay() > 0 && t.getDay() < 6) {
    load("openmarket").then(d => { if (d?.picks?.length && d.tradeDate === t.toISOString().slice(0, 10) && state.tab === "premarket") $$(".seg")[1].click(); });
  }
  // refresh data every 5 minutes while open
  setInterval(() => { state.data = {}; render(); }, 300000);
})();
