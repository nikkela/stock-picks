(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const inr = n => n == null ? "—" : "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = n => (n > 0 ? "+" : "") + Number(n).toFixed(2) + "%";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const state = { tab: "premarket", filter: "All", data: {} };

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
        <div class="price"><b>${inr(p.ltp ?? p.prevClose)}</b><span class="chg ${up ? "up" : "down"}">${pct(p.changePct)}</span></div>
      </div>
      ${spark(p.spark, up)}
      <div class="levels">
        <div class="lv buy"><span>Buy above</span><b>${inr(p.entry)}</b></div>
        <div class="lv sl"><span>Stop loss</span><b>${inr(p.sl)}</b></div>
        <div class="lv tg"><span>Target 1</span><b>${inr(p.t1)}</b></div>
        <div class="lv tg"><span>Target 2</span><b>${inr(p.t2)}</b></div>
      </div>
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
    list.innerHTML = picks.map(card).join("");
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
    const rows = [...d.trades].reverse().slice(0, 120).map(t => {
      const [lbl, cls] = STATUS[t.status] || [t.status, "b-none"];
      const p = t.pnlPct == null ? "" : `<small class="${t.pnlPct >= 0 ? "up" : "down"}">${pct(t.pnlPct)}</small>`;
      return `<div class="row"><div><b>${esc(t.symbol)}</b><small>${esc(t.setup)}</small></div>
        <div><small>${fmtDate(t.date)}</small>${inr(t.entry)}</div>
        <div style="text-align:right"><span class="badge ${cls}">${lbl}</span>${p}</div></div>`;
    }).join("");
    list.innerHTML = `<div class="stats">
        <div class="stat"><span>Win rate</span><b>${s.winRate == null ? "—" : s.winRate + "%"}</b></div>
        <div class="stat"><span>Closed trades</span><b>${s.closed ?? 0}</b></div>
        <div class="stat"><span>Avg. result</span><b class="${(s.avgPnl ?? 0) >= 0 ? "up" : "down"}">${s.avgPnl == null ? "—" : pct(s.avgPnl)}</b></div>
        <div class="stat"><span>Total tracked</span><b>${s.total ?? 0}</b></div>
      </div><div class="table">${rows}</div>`;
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
      ${spark(p.spark, p.changePct >= 0)}
      <div class="ladder">
        <div><span>🎯 Target 2</span><b class="up">${inr(p.t2)}<em>+${g(p.t2)}</em></b></div>
        <div><span>🎯 Target 1</span><b class="up">${inr(p.t1)}<em>+${g(p.t1)}</em></b></div>
        <div><span>🟦 Buy above</span><b style="color:var(--blue)">${inr(p.entry)}</b></div>
        <div><span>🛑 Stop loss</span><b class="down">${inr(p.sl)}<em>−${p.riskPct}%</em></b></div>
      </div>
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
