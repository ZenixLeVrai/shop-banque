/* Interface du site. Le moteur de calcul est dans core.js. */
(function () {
  'use strict';
  const C = window.Core, DAY = C.DAY;
  const KEY = 'shopsite_v1';
  const BUILD = '2027-01-02-c';   /* change à chaque mise en ligne : les appareils se rechargent tout seuls */
  const DEFAULT_CSV = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQFW5eExlDOKSh4E7B34NNjGvic-sMD94X_pvRvbYdnz9ekQ5_EHYrQahN42uEyjsaE0Wmu5vhwhNlH/pub?gid=0&single=true&output=csv';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
  const fmt = n => nf.format(Math.round(n || 0));
  const gold = n => fmt(n) + ' g';
  const frn = n => (window.FR && window.FR[n]) || '';
  const nz = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const nm = n => nz(n + ' ' + frn(n));
  const dFmt = t => t ? new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const dShort = t => t ? new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
  const pad = n => String(n).padStart(2, '0');
  const localInput = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const ago = t => { const m = (Date.now() - t) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' j'; };

  /* ---------- Sauvegarde ---------- */
  const DEF = () => ({ settings: { maxStacks: 108, coverDays: 5, csvUrl: '' }, blocks: {}, extra: [], refills: [], orders: [], meta: {} });
  let S = DEF();
  try { const r = JSON.parse(localStorage.getItem(KEY) || 'null'); if (r) { S = Object.assign(DEF(), r); S.settings = Object.assign(DEF().settings, r.settings); } } catch (_) { }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('⚠️ Impossible de sauvegarder dans le navigateur.'); } }

  const IDB = {
    open() { return this.p || (this.p = new Promise((ok, ko) => { if (!window.indexedDB) return ko(); const r = indexedDB.open('shopsite', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { this.p = null; }; ok(r.result); }; r.onerror = () => ko(); }).catch(x => { this.p = null; throw x; })); },
    async get(k) { try { const db = await this.open(); return await new Promise(ok => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); }); } catch (_) { return undefined; } },
    async set(k, v) { try { const db = await this.open(); return await new Promise(ok => { const t = db.transaction('kv', 'readwrite'); k === null ? t.objectStore('kv').clear() : t.objectStore('kv').put(v, k); t.oncomplete = () => ok(true); t.onerror = () => ok(false); }); } catch (_) { return false; } }
  };


  /* ---------- Partage en équipe : journal d'événements (local + script Google) ---------- */
  const SYNC_CODE = '0000';   /* code d'équipe, identique à celui du script Google */
  const SYNC_URL = 'https://script.google.com/macros/s/AKfycbzqAVg5QNuyc7QoZ5zEGnoSyjT0uYv_Ve2NGib3kacUOwcc1peLC7_tmiJo-fdjGe4u3Q/exec';   /* adresse du script Google (déploiement « application web »), à renseigner */
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } };
  let EV = lsGet('shopsite_events', []), OUT = new Set(lsGet('shopsite_outbox', []));
  let SY = Object.assign({ url: SYNC_URL, code: SYNC_CODE, who: '' }, lsGet('shopsite_sync', {}));
  if (SYNC_URL) SY.url = SYNC_URL; if (SYNC_CODE) SY.code = SYNC_CODE;
  let syncState = { ok: null, msg: '' }, pulling = false;
  const syncOn = () => !!(SY.url && SY.code);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function persistEv() { lsSet('shopsite_events', EV); lsSet('shopsite_outbox', Array.from(OUT)); }
  function rebuild() { const R = C.reduceEvents(EV); S.blocks = R.blocks; S.extra = R.extra; S.refills = R.refills; S.orders = R.orders; S.events = R.events; S.aliases = R.aliases; S.settings = Object.assign({}, DEF().settings, { csvUrl: S.settings.csvUrl }, R.settings); }
  function emit(type, d) {
    const ev = { id: newId(), ts: Date.now(), who: SY.who || '', type, d }; EV.push(ev); OUT.add(ev.id); return ev;
  }
  function commit(msg) { persistEv(); rebuild(); save(); recompute(); if (dlg.open) closeModal(); render(); if (msg) toast(msg); pull(); }
  function legacyToEvents(L) {
    const out = [], mk = (type, d, ts) => out.push({ id: newId(), ts: ts || Date.now(), who: '', type, d });
    Object.keys(L.blocks || {}).forEach(n => mk('block', Object.assign({ n }, L.blocks[n])));
    (L.extra || []).forEach(n => mk('extra', { n }));
    (L.refills || []).filter(r => !r.orderId).forEach(r => mk('refill', { id: newId(), bloc: r.bloc, q: r.q, note: r.note, t: r.t }, r.t));
    (L.orders || []).forEach(o => { const id = newId(); mk('order', { id, bloc: o.bloc, q: o.q, fo: o.fo, note: o.note, t: o.t }, o.t); if (o.rt) mk('order_recv', { id, rt: o.rt, rid: newId() }, o.rt); });
    const st = L.settings || {}; if (st.maxStacks && st.maxStacks !== 108 || st.coverDays && st.coverDays !== 5) mk('settings', { maxStacks: st.maxStacks, coverDays: st.coverDays });
    return out;
  }
  if (!EV.length && !lsGet('shopsite_migrated', false)) { legacyToEvents(S).forEach(ev => { EV.push(ev); OUT.add(ev.id); }); lsSet('shopsite_migrated', true); persistEv(); }
  rebuild();
  async function flush() {
    if (!syncOn() || !OUT.size) return true;
    const ids = new Set(OUT), evs = EV.filter(x => ids.has(x.id));
    try {
      const r = await fetch(SY.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ code: SY.code, events: evs }) });
      const j = await r.json(); if (j.error) throw new Error(j.error === 'code' ? 'Code incorrect' : j.error);
      evs.forEach(x => OUT.delete(x.id)); persistEv(); return true;
    } catch (err) { syncState = { ok: false, msg: String(err && err.message || err) }; return false; }
  }
  /* Nouvelles lignes de logs lues en direct dans le Google Sheet (via le script de partage) : pas besoin d'attendre le CSV publié */
  let idbT = 0, scriptLogs = false, lastCsv = 0;
  const idbNow = () => { if (idbT) { clearTimeout(idbT); idbT = 0; } return IDB.set('logs2', { raw: S.meta.raw, logs: LOGS }); };
  const idbSoon = () => { if (idbT) return; idbT = setTimeout(() => { idbT = 0; idbNow(); }, 15000); };
  function addLogRows(lg, since) {
    if (!LOGS.length || !lg || !lg.header || !lg.rows || !lg.rows.length || S.meta.raw !== since) return;
    const csv = [lg.header].concat(lg.rows).map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const r = C.parseLogs(csv); if (r.error) return;
    S.meta.raw = since + lg.rows.length;
    const have = new Set(); for (const l of LOGS) if (l.id) have.add(l.id);
    const fresh = r.logs.filter(l => !l.id || !have.has(l.id));
    if (!fresh.length) return;
    LOGS = LOGS.concat(fresh).sort((a, b) => a.t - b.t); S.meta.count = LOGS.length; S.meta.loadedAt = Date.now(); S.meta.source = 'Google Sheets (direct)';
    save(); idbSoon(); recompute(); softRender();
  }
  async function pull() {
    if (!syncOn() || pulling) return; pulling = true;
    try {
      if (!(await flush())) return;
      const since = LOGS.length && S.meta && S.meta.raw != null ? S.meta.raw : null;
      const r = await fetch(SY.url + (SY.url.includes('?') ? '&' : '?') + 'code=' + encodeURIComponent(SY.code) + (since != null ? '&logs=1&since=' + since : '') + '&shops=1', { cache: 'no-store' });
      const j = await r.json(); if (j.error) throw new Error(j.error === 'code' ? 'Code incorrect' : j.error);
      const have = new Set(EV.map(x => x.id)); let add = 0;
      for (const x of j.events || []) if (!have.has(x.id)) { EV.push(x); have.add(x.id); add++; }
      syncState = { ok: true, msg: '' }; LASTSYNC = Date.now(); updateFoot();
      if (since != null && j.logs) { scriptLogs = true; addLogRows(j.logs, since); }
      if (j.shops) { const av = JSON.stringify(ETAT); setEtat(j.shops); if (JSON.stringify(ETAT) !== av) add++; }
      if (add) { persistEv(); rebuild(); save(); recompute(); softRender(); }
    } catch (err) { syncState = { ok: false, msg: String(err && err.message || err) }; }
    finally { pulling = false; }
  }
  const busy = () => dlg.open || (document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName));
  function askName(force) {
    if (!force && SY.who) return;
    modal(`<h2>👋 Bienvenue !</h2><p class="muted">Comment tu t'appelles ? Ton nom s'affichera à côté de ce que tu fais (comptages, commandes…) pour que les autres s'y retrouvent.</p><input class="field" id="nm" maxlength="30" placeholder="Ton prénom ou pseudo" value="${e(SY.who)}" style="margin-top:14px"><div class="dlg-foot"><button type="button" class="btn primary big" data-act="set-name">C'est parti</button></div>`);
    setTimeout(() => { const i = $('#nm'); if (i) { i.focus(); i.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); ACT['set-name'](); } }; } }, 50);
  }
  let LASTSYNC = 0;
  const hhmm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  function updateFoot() {
    const f = $('#side-foot'), sl = $('#sync-line'); if (!f) return;
    let h = LOGS.length ? `${fmt(LOGS.length)} transactions<br>jusqu'au ${dShort(LAST)} à ${hhmm(LAST)}` : 'Aucune donnée chargée';
    if (LASTSYNC) h += `<br>🔄 Actualisé à ${hhmm(LASTSYNC)}`;
    if (syncOn()) h += '<br>' + (syncState.ok === false ? '⚠️ Partage : ' + e(syncState.msg) : '👥 Partagé avec l\'équipe') + '<br>👤 ' + e(SY.who || '?') + ' · <a href="#" data-act="rename" style="text-decoration:underline">changer</a>';
    h += `<br><span class="muted" style="font-size:11px">version ${BUILD}</span>`;
    f.innerHTML = h;
    if (sl) sl.innerHTML = (LOGS.length ? `Données jusqu'au ${dShort(LAST)} à ${hhmm(LAST)}` : 'Aucune donnée') + (LASTSYNC ? ` · 🔄 ${hhmm(LASTSYNC)}` : '') + (syncOn() ? (syncState.ok === false ? ' · ⚠️ partage' : ' · 👥') : '');
  }
  let DEFER = false;
  function softRender() { if (busy()) { DEFER = true; const c = counts(), nb = $('#nav-badge'); nb.hidden = !c.order; nb.textContent = c.order; return; } render(); }
  /* des données sont arrivées pendant que tu tapais ou qu'une fenêtre était ouverte : on met la page à jour dès que c'est fini */
  setInterval(() => { if (DEFER && !busy()) render(); }, 1500);

  /* ---------- Données calculées ---------- */
  let LOGS = [], BYB = new Map(), LAST = 0, RES = [], ALL = null, PEND = new Map(), PL = {}, EVR = null, ALSIG = '', LK = '', LKL = null, STA = {};
  /* Stock en direct : dernier stock connu de chaque shop (lu par l'API, sans comptage manuel) */
  let ETAT = [], LIVE = {};
  try { ETAT = JSON.parse(localStorage.getItem('shopsite_etat') || '[]'); } catch (_) { }
  const LIVE_MAX_AGE = 24 * 3600;   // au-delà d'un jour sans nouvelle d'un shop, on ne s'y fie plus
  function buildLive() {
    LIVE = {}; if ((S.settings || {}).live === false) return;
    const lo = (S.settings || {}).liveOwners, ow = lo && lo.length ? new Set(lo.map(x => x.toLowerCase())) : null, now = Date.now() / 1000;
    ETAT.forEach(r => { if (r.type !== 'selling' || (ow && !ow.has(String(r.proprio).toLowerCase())) || r.stock_lots === '' || r.stock_lots == null || !(Number(r.lot) > 0)) return;
      const a = LIVE[r.nom] || (LIVE[r.nom] = { units: 0, n: 0, t: Infinity, old: false }); a.units += Number(r.stock_lots) * Number(r.lot); a.n++; a.t = Math.min(a.t, Number(r.maj)); if (now - Number(r.maj) > LIVE_MAX_AGE) a.old = true; });
    for (const k in LIVE) if (LIVE[k].old) delete LIVE[k];
  }
  function setEtat(o) {
    if (!o || !Array.isArray(o.rows) || !Array.isArray(o.cols)) return;
    ETAT = o.rows.map(r => { const x = {}; o.cols.forEach((c, i) => { x[c] = r[i]; }); return x; });
    try { localStorage.setItem('shopsite_etat', JSON.stringify(ETAT)); } catch (_) { }
  }
  function recompute() {
    const lk = LOGS.length + '|' + (LOGS.length ? LOGS[LOGS.length - 1].id + '|' + LOGS[0].id : '');
    const al = aliasMap(), HD = C.headsOf(S), sig = Object.keys(al).map(k => k + '>' + al[k]).join('|') + '#' + JSON.stringify(HD);
    if (lk !== LK || LOGS !== LKL || sig !== ALSIG) { LK = lk; LKL = LOGS; ALSIG = sig; for (const l of LOGS) { if (l.p0 === undefined) l.p0 = l.p; l.p = al[l.p0.toLowerCase()] || l.p0; if (l.b0 === undefined) l.b0 = l.b; l.b = C.splitHead(l.b0, l.pu, l.q, l.g, HD); } BYB = C.groupByBlock(LOGS); ALL = null; STA = {}; EVR = null; }
    LAST = LOGS.length ? LOGS[LOGS.length - 1].t : Date.now();
    const names = new Set([...BYB.keys(), ...S.extra, ...Object.keys(S.blocks), ...S.orders.map(o => o.bloc)].filter(n => !C.isHeadName(n) || BYB.has(n)));
    buildLive();
    RES = Array.from(names).sort((a, b) => a.localeCompare(b)).map(n => C.computeBlock(n, S.blocks[n], BYB.get(n), S.refills.filter(r => r.bloc === n), S.settings, LAST, LIVE[n]));
    PEND = new Map(); S.orders.forEach(o => { if (!o.rt) PEND.set(o.bloc, (PEND.get(o.bloc) || 0) + o.q); });
    RES.forEach(r => { r.cat = (S.blocks[r.name] || {}).cat || C.catOf(r.name); r.pending = PEND.get(r.name) || 0; r.rest = Math.max(0, r.toOrderUnits - r.pending); r.restStacks = Math.ceil(r.rest / r.stack); });
    if (!ALL && LOGS.length) ALL = C.analyze(LOGS);
  }
  const resOf = n => RES.find(r => r.name === n);
  const catOrder = () => { const base = C.CATS.map(c => c.id), o = (S.settings.catOrder || []).filter(id => base.includes(id)); return o.concat(base.filter(id => !o.includes(id))); };
  const catInfo = id => C.CATS.find(c => c.id === id) || C.CATS[C.CATS.length - 1];
  const catLabel = id => catInfo(id).emoji + ' ' + catInfo(id).label;
  const byCat = (a, b) => { if (!CO || CO.s !== S.settings.catOrder) CO = { s: S.settings.catOrder, m: new Map(catOrder().map((id, i) => [id, i])) }; return CO.m.get(a.cat) - CO.m.get(b.cat) || a.name.localeCompare(b.name); };
  let CO = null;
  const counts = () => { const c = { order: 0, watch: 0, ok: 0, recount: 0, nodate: 0, todo: 0 }; RES.forEach(r => c[r.status]++); return c; };
  const LBL = { order: 'À commander', watch: 'À surveiller', ok: 'OK', recount: 'À recompter', nodate: 'Date manquante', todo: 'Pas encore compté' };
  const tag = s => `<span class="tag ${s}">${LBL[s]}</span>`;

  async function ingest(text, source, auto) {
    const r = C.parseLogs(text);
    if (r.error) { if (!auto) toast('❌ ' + r.error); return false; }
    if (!r.logs.length) { if (!auto) toast('❌ Aucune ligne valide trouvée dans ce fichier.'); return false; }
    if (auto && S.meta && S.meta.raw > r.raw) return false; // le script Google a déjà des lignes plus récentes que le CSV publié
    LOGS = r.logs;
    S.meta = { count: LOGS.length, source, loadedAt: Date.now(), len: text.length, skipped: r.skipped, raw: source === 'demo' ? null : r.raw };
    save(); const ok = await idbNow();
    recompute(); auto ? softRender() : render();
    if (!auto) toast(`✅ ${fmt(LOGS.length)} transactions chargées` + (ok ? '' : ' (non gardées en mémoire du navigateur)'));
    return true;
  }

  /* ---------- Petits outils d'interface ---------- */
  function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; $('#toasts').appendChild(t); setTimeout(() => t.remove(), 4200); }
  const dlg = $('#dlg');
  function modal(html, wide) { $('#dlg-body').innerHTML = html; dlg.classList.toggle('wide', !!wide); if (!dlg.open) dlg.showModal ? dlg.showModal() : dlg.setAttribute('open', ''); }
  function closeModal() { dlg.close ? dlg.close() : dlg.removeAttribute('open'); }
  dlg.addEventListener('click', ev => { if (ev.target === dlg) closeModal(); });
  dlg.addEventListener('close', () => { if (INVOPEN) { INVOPEN = false; try { snapInv(); } catch (_) { } } });
  function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).catch(() => { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (_) { } t.remove(); }).then(() => { }); toast('📋 Copié !'); }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  const bn = n => e(n) + (frn(n) ? ' <span class="fr">(' + e(frn(n)) + ')</span>' : '');
  const val = id => { const el = document.getElementById(id); return el ? el.value : ''; };

  /* ---------- Graphiques ---------- */
  let CH = [];
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  if (window.Chart) { Chart.defaults.font.family = '"Schibsted Grotesk", system-ui, sans-serif'; Chart.defaults.color = '#59635d'; }
  function mk(id, type, data, o) {
    o = o || {}; if (typeof Chart === 'undefined') return; const el = document.getElementById(id); if (!el) return;
    const txt = css('--muted'), grid = css('--border'), pie = type === 'doughnut';
    const opt = { responsive: true, maintainAspectRatio: false, animation: { duration: 350 }, indexAxis: o.h ? 'y' : 'x',
      plugins: { legend: { display: data.datasets.length > 1 || pie, labels: { color: txt, boxWidth: 12 } }, tooltip: { callbacks: { label: c => ' ' + (c.dataset.label ? c.dataset.label + ' : ' : '') + fmt(c.parsed.y != null && !o.h ? c.parsed.y : (c.parsed.x != null ? c.parsed.x : c.parsed)) + (o.unit || '') } } },
      scales: pie ? {} : { x: { stacked: !!o.stack, grid: { display: false }, ticks: { color: txt, maxRotation: 0, autoSkipPadding: 14 } }, y: { stacked: !!o.stack, beginAtZero: true, grid: { color: grid }, ticks: { color: txt } } } };
    CH.push(new Chart(el, { type, data, options: opt }));
  }
  const killCharts = () => { CH.forEach(c => { try { c.destroy(); } catch (_) { } }); CH = []; };
  const G = '#3f9a68', O = '#d98a1c', B = '#2f7f9e', V = '#8264c4';

  /* ---------- Pages ---------- */
  const UI = { filter: 'all', q: '', sort: 'urg', period: 30, scount: false, sq: '', st: 'all', so: 'all', from: '', to: '', page: 0, bucket: 'week', icat: 'all', cat: 'all' };
  const TITLES = {
    accueil: ['Accueil', 'Le résumé de ton shop en un coup d\'œil'], stock: ['Stock', 'Combien il reste de chaque bloc'],
    inventaire: ['Faire l\'inventaire', 'Note ce que tu as compté dans les coffres'], commande: ['À commander', 'Ce qu\'il faut remettre en rayon'],
    profil: ['Profil', 'Tout savoir sur un joueur ou un bloc'], stats: ['Statistiques', 'Ventes, achats, joueurs, heures d\'affluence'], recherche: ['Recherche', 'Retrouve n\'importe quelle transaction'],
    event: ['Event', 'Concours : les meilleurs acheteurs et vendeurs d\'une période'],
    reglages: ['Réglages', 'Charger les données, sauvegarder, personnaliser']
  };
  let cur = 'accueil';
  const hero = () => `<div class="hero" id="drop"><h2>📥 Charge tes données pour commencer</h2>
    <p>Dépose ici le fichier <b>logs.csv</b> (l'onglet « Logs » de ton Google Sheet, exporté en CSV). Le fichier est lu uniquement dans ton navigateur.</p>
    <div class="row" style="justify-content:center"><button class="btn primary big" data-act="pick">Choisir le fichier</button><button class="btn big" data-act="demo">Essayer avec des données d'exemple</button></div></div>`;

  const P = {};
  P.accueil = () => {
    if (!LOGS.length) return hero() + `<div class="card mt"><h2>Comment ça marche ?</h2><div class="steps mt">
      <div class="step"><div><b>Charge tes logs</b><br><span class="muted">Dans Google Sheets : onglet « Logs » → Fichier → Télécharger → CSV. Puis dépose-le ici.</span></div></div>
      <div class="step"><div><b>Fais ton premier inventaire</b><br><span class="muted">Va dans « Stock », clique sur « Faire l'inventaire », compte tes coffres et note les chiffres. Le site calcule ensuite tout seul.</span></div></div>
      <div class="step"><div><b>Regarde « À commander »</b><br><span class="muted">Le site te dit quels blocs sont presque épuisés et combien en remettre.</span></div></div></div></div>`;
    const c = counts(), total = RES.length, counted = total - c.todo;
    const urgent = RES.filter(r => r.status === 'order').sort((a, b) => a.fill - b.fill).slice(0, 8);
    const k = (cl, t, n, s, f) => `<a class="card kpi ${cl}" href="#/stock" data-act="goto" data-f="${f}"><small>${t}</small><b>${fmt(n)}</b><span>${s}</span></a>`;
    const day = ALL.dayList.slice(-1)[0];
    return `<div class="grid g5">${k('red', 'À commander', c.order, 'sous le seuil', 'order')}${k('orange', 'À surveiller', c.watch, 'bientôt bas', 'watch')}${k('green', 'Stock OK', c.ok, 'rien à faire', 'ok')}${k('violet', 'À recompter', c.recount + c.nodate, 'chiffres douteux', 'recount')}${k('grey', 'Pas encore comptés', c.todo, `sur ${fmt(total)} blocs`, 'todo')}</div>
    ${counted < total * 0.2 ? `<div class="callout mt">👋 <b>Prochaine étape :</b> fais ton premier inventaire (page Stock, bouton « Faire l'inventaire »). Tant qu'un bloc n'est pas compté, le site ne peut pas dire combien il en reste.</div>` : ''}
    ${momentHtml()}
    <div class="grid g2 mt"><div class="card"><h2>🚨 Les plus urgents</h2><p class="hint">Ces blocs sont sous leur seuil.</p>
      ${urgent.length ? urgent.map(r => `<div class="urgent"><div class="sp"><span class="name" data-block="${e(r.name)}">${bn(r.name)}</span><span class="sub">${fmt(r.stock)} en stock · seuil ${fmt(r.thrUnits)}</span></div><div class="bar order"><i style="width:${Math.min(100, Math.max(2, r.fill * 100))}%"></i></div><b>+${fmt(r.toOrderStacks)} stacks</b></div>`).join('') + `<div class="mt"><a class="btn primary" href="#/commande">Voir toute la liste</a></div>` : `<div class="empty">${counted ? '🎉 Rien d\'urgent pour le moment.' : 'Compte tes blocs pour voir les urgences ici.'}</div>`}</div>
    <div class="card"><h2>💰 Derniers jours</h2><p class="hint">Dernière transaction : ${dFmt(LAST)} (il y a ${ago(LAST)})</p>
      <div class="grid g2"><div><span class="muted">Ventes ce jour-là</span><br><b style="font-size:22px">${gold(day.v)}</b></div><div><span class="muted">Achats ce jour-là</span><br><b style="font-size:22px">${gold(day.a)}</b></div></div>
      <div class="chart short mt"><canvas id="c-home"></canvas></div></div></div>${feed()}`;
  };
  P.accueil.after = () => { if (!ALL) return; const L = ALL.dayList.slice(-30); mk('c-home', 'bar', { labels: L.map(d => d.k.slice(5)), datasets: [{ label: 'Ventes', data: L.map(d => Math.round(d.v)), backgroundColor: G }, { label: 'Achats', data: L.map(d => Math.round(d.a)), backgroundColor: O }] }, { unit: ' g' }); };

  function feed() {
    const L = EV.filter(x => ['block', 'refill', 'order', 'order_recv', 'order_undo', 'order_del', 'refill_del', 'extra', 'event', 'event_del'].includes(x.type)).sort((a, b) => b.ts - a.ts).slice(0, 10);
    const txt = x => { const d = x.d || {}, o = S.orders.find(y => y.id === d.id);
      switch (x.type) { case 'block': return 'count' in d && d.count !== null ? `a compté <b>${bn(d.n)}</b> : ${fmt(d.count)}` : `a modifié <b>${bn(d.n)}</b>`; case 'refill': return `a réapprovisionné <b>${bn(d.bloc)}</b> (+${fmt(d.q)})`; case 'order': return `a commandé <b>${bn(d.bloc)}</b> (${fmt(d.q)})`; case 'order_recv': return `a reçu la commande de <b>${e(o ? o.bloc : '?')}</b>`; case 'order_undo': return `a annulé la réception de <b>${e(o ? o.bloc : '?')}</b>`; case 'order_del': return 'a supprimé une commande'; case 'refill_del': return 'a supprimé un réapprovisionnement'; case 'extra': return `a ajouté le bloc <b>${bn(d.n)}</b>`; case 'event': return `a configuré l'event <b>${e(d.name)}</b>`; case 'event_del': return 'a supprimé un event'; } return ''; };
    return `<div class="card mt"><h2>👥 Activité de l'équipe</h2><p class="hint">Les actions de tous ceux qui utilisent le site.</p>${L.length ? L.map(x => `<div class="urgent"><div class="sp"><b>${e(x.who || 'Quelqu\'un')}</b> ${txt(x)}</div><span class="muted">${dFmt(x.ts)}</span></div>`).join('') : '<div class="empty">Rien pour le moment.</div>'}</div>`;
  }

  const FILTERS = [['all', 'Tous'], ['order', 'À commander'], ['watch', 'À surveiller'], ['ok', 'OK'], ['recount', 'À recompter'], ['todo', 'Pas comptés']];
  const RANK = { order: 0, recount: 1, watch: 2, nodate: 3, ok: 4, todo: 5 };
  P.stock = () => {
    if (!RES.length) return hero();
    const c = counts();
    const nl = Object.keys(LIVE).length, tm = ETAT.length ? Math.max(...ETAT.map(x => Number(x.maj) * 1000)) : 0;
    return `<div class="row inv-bar"><span class="sp muted">${nl ? '🟢 ' + nl + ' bloc(s) lus en direct dans les shops · dernière actualisation à ' + hhmm(tm) + ' · ' : ''}${c.todo ? c.todo + ' bloc(s) pas encore comptés' : 'Tous les blocs sont comptés'}</span><button class="btn primary big" data-act="inv-open">📝 Faire l'inventaire</button></div><div class="card"><div class="row"><input class="search" id="q" placeholder="🔎 Chercher un bloc…" value="${e(UI.q)}"><select id="catf"><option value="all">Tous les types</option>${catOrder().map(id => `<option value="${id}">${catLabel(id)}</option>`).join('')}</select><select id="sort"><option value="urg">Trier : urgence</option><option value="az">Trier : A → Z</option><option value="sales">Trier : plus vendus</option><option value="days">Trier : jours restants</option><option value="type">Trier : type (ordre du shop)</option></select><span class="sp"></span><div class="pills">${FILTERS.map(([k, l]) => `<button class="pill ${UI.filter === k ? 'on' : ''}" data-act="filter" data-f="${k}">${l}${k === 'all' ? '' : ' (' + (k === 'recount' ? c.recount + c.nodate : c[k]) + ')'}</button>`).join('')}</div></div>
      <div class="scroll mt"><table class="tbl"><thead><tr><th>Bloc</th><th class="num">Stock</th><th class="num">Stacks</th><th class="hm">Remplissage</th><th class="num hm">Seuil</th><th class="num hm">Jours restants</th><th>État</th></tr></thead><tbody id="stock-body"></tbody></table></div></div>`;
  };
  function stockRows() {
    let L = RES.filter(r => (UI.filter === 'all' || r.status === UI.filter || (UI.filter === 'recount' && r.status === 'nodate')) && (!UI.q || nm(r.name).includes(nz(UI.q))) && (UI.cat === 'all' || r.cat === UI.cat));
    const s = UI.sort;
    L.sort(s === 'type' ? byCat : s === 'az' ? (a, b) => a.name.localeCompare(b.name) : s === 'sales' ? (a, b) => b.sales30 - a.sales30 : s === 'days' ? (a, b) => (a.daysLeft == null) - (b.daysLeft == null) || a.daysLeft - b.daysLeft
      : (a, b) => RANK[a.status] - RANK[b.status] || (a.fill || 0) - (b.fill || 0) || a.name.localeCompare(b.name));
    $('#stock-body').innerHTML = L.length ? L.map(r => `<tr class="r-${r.status}"><td><span class="name" data-block="${e(r.name)}">${bn(r.name)}</span><span class="sub">${catInfo(r.cat).emoji} ${e(catInfo(r.cat).label)} · stack de ${r.stack}${r.pending ? ' · <b>+' + fmt(r.pending) + ' en commande</b>' : ''}</span></td>
      <td class="num">${r.stock == null ? '—' : (r.live ? '<span title="Lu en direct dans ' + r.liveShops + ' shop(s) à ' + hhmm(r.live) + '">🟢 </span>' : '') + fmt(r.stock)}</td><td class="num">${r.stacks == null ? '—' : nf1.format(r.stacks)}</td>
      <td class="hm">${r.fill == null ? '' : `<div class="bar ${r.status}"><i style="width:${Math.min(100, Math.max(2, r.fill * 100))}%"></i></div>`}</td>
      <td class="num hm">${thrTxt(r)} ${r.thrAuto ? '<span class="tag auto">auto</span>' : ''}</td><td class="num hm">${r.daysLeft == null ? '—' : r.daysLeft > 99 ? '99+' : nf1.format(r.daysLeft)}</td><td>${tag(r.status)}</td></tr>`).join('')
      : `<tr><td colspan="7" class="empty">Aucun bloc ne correspond.</td></tr>`;
  }
  P.stock.after = () => { $('#sort').value = UI.sort; $('#catf').value = UI.cat; $('#catf').onchange = ev => { UI.cat = ev.target.value; stockRows(); }; stockRows(); $('#q').oninput = ev => { UI.q = ev.target.value; stockRows(); }; $('#sort').onchange = ev => { UI.sort = ev.target.value; stockRows(); }; };

  const invHtml = () => {
    return `<h2>📝 Faire l'inventaire</h2><details class="callout"><summary style="cursor:pointer"><b>📝 Comment faire ?</b> <span class="muted">(clique pour lire)</span></summary><p style="margin-top:8px"> Compte ce qu'il y a dans les coffres d'un shop, remplis ce que tu vois : les <b>lots sur le panneau</b> du shop (le coffre fermé) et/ou les <b>stacks du tonneau</b> (+ les unités en vrac s'il en manque, ex. 5 stacks + 28). Le total en unités se calcule tout seul. Si le shop vend par lot de 48, écris 48 dans « Lot de vente » (c'est mémorisé), puis clique sur « Enregistrer ». Tu peux ne remplir que quelques blocs à la fois.</p></details>
    <div class="mt"><div class="row"><label><b>Date du comptage :</b> <input type="datetime-local" id="ct" value="${localInput(Date.now())}" title="Vide ou inchangé = heure à laquelle tu as saisi chaque bloc"></label><input class="search" id="iq" placeholder="🔎 Chercher un bloc…"><label><input type="checkbox" id="only" ${UI.scount ? 'checked' : ''}> Seulement les blocs pas encore comptés</label><span class="sp"></span><button class="btn primary big" data-act="save-count">💾 Enregistrer le comptage</button></div>
    <p class="hint mt">Astuce : chaque bloc est daté à l'instant où tu le saisis (tu peux forcer une date ci-dessus). Seules les ventes et achats <i>après</i> ce moment sont retirés / ajoutés au stock.</p>
    <div class="pills" id="icats" style="margin-bottom:12px"><button class="pill ${UI.icat === 'all' ? 'on' : ''}" data-act="icat" data-c="all">Tous</button>${catOrder().filter(id => RES.some(r => r.cat === id)).map(id => `<button class="pill ${UI.icat === id ? 'on' : ''}" data-act="icat" data-c="${id}">${catLabel(id)} (${RES.filter(r => r.cat === id).length})</button>`).join('')}</div>
    <div class="scroll"><table class="tbl stackm"><thead><tr><th>Bloc</th><th class="num">Déjà compté</th><th>Lot de vente <small>(unités)</small></th><th>Lots sur le panneau</th><th>Tonneau (stacks + unités en vrac)</th><th>= Total unités</th><th>Seuil</th></tr></thead><tbody id="inv-body"></tbody></table></div></div>
    <div class="dlg-foot"><button type="button" class="btn" data-act="close">Fermer</button></div>`;
  };
  let INVOPEN = false;
  function openInv() { if (!RES.length) return; INVOPEN = true; modal(invHtml(), true); invAfter(); }
  let INV = {};
  function snapInv() {
    $$('#inv-body tr[data-n]').forEach(tr => { const n = tr.dataset.n, g = x => $('[data-' + x + ']', tr).value, v = { u: g('u'), s: g('s'), x: g('x'), t: g('t'), tu: g('tu'), p: g('p'), l: g('l') };
      if (tr.dataset.dirty) { v.ts = (INV[n] && INV[n].ts) || +tr.dataset.ts || Date.now(); v.d = 1; INV[n] = v; } else delete INV[n]; });
  }
  /* Seuil : stocké en stacks, mais affichable (et saisissable) en stacks ou en lots de vente, au choix par bloc */
  const lotOf = r => (S.blocks[r.name] || {}).lot || r.stack;
  const thuOf = r => (S.blocks[r.name] || {}).thu === 'lot' ? 'lot' : 'stack';
  const r2 = x => Math.round(x * 100) / 100;
  const toUnit = (st, r, u, lot) => r2(u === 'lot' ? st * r.stack / (lot || lotOf(r)) : st);
  const fromUnit = (v, r, u, lot) => u === 'lot' ? v * (lot || lotOf(r)) / r.stack : v;
  const thrTxt = r => { const u = thuOf(r), v = toUnit(r.thrStacks, r, u); return nf1.format(v) + (u === 'lot' ? ' lot' : ' stack') + (v > 1 ? 's' : ''); };
  const uOpts = u => `<option value="stack" ${u === 'stack' ? 'selected' : ''}>stacks</option><option value="lot" ${u === 'lot' ? 'selected' : ''}>lots</option>`;
  /* ce qui a déjà été compté revient dans les cases (détail panneau / tonneau si on l'a gardé, sinon le total est réparti en stacks + vrac) */
  function prefill(b, k) {
    const o = { u: '', s: '', x: '', t: b.threshold != null ? String(toUnit(b.threshold, { stack: k }, b.thu === 'lot' ? 'lot' : 'stack', b.lot || k)) : '', tu: b.thu === 'lot' ? 'lot' : 'stack', p: '', l: b.lot != null ? String(b.lot) : '' };
    if (b.count != null) { o.u = String(b.count);
      if (b.bp != null || b.bs != null || b.bx != null) { o.p = b.bp ? String(b.bp) : ''; o.s = b.bs ? String(b.bs) : ''; o.x = b.bx ? String(b.bx) : ''; }
      else { o.s = Math.floor(b.count / k) ? String(Math.floor(b.count / k)) : ''; o.x = b.count % k ? String(b.count % k) : ''; } }
    return o;
  }
  const rowHtml = r => { const b = S.blocks[r.name] || {}, k = INV[r.name] || prefill(b, r.stack); return `<tr data-n="${e(r.name)}" data-k="${r.stack}"${k.ts ? ' data-ts="' + k.ts + '"' : ''}${k.d ? ' data-dirty="1"' : ''}><td><span class="name" data-edit="${e(r.name)}">${bn(r.name)}</span><span class="sub">stack de ${r.stack}</span></td>
      <td class="num" data-label="Déjà compté">${r.stock == null ? '—' : fmt(r.stock) + (r.live ? ' <span class="sub" title="Stock lu directement dans ' + r.liveShops + ' shop(s) par l\'API">🟢 en direct · ' + hhmm(r.live) + '</span>' : ' <span class="sub">le ' + dShort(r.countT) + '</span>')}</td>
      <td data-label="Lot de vente (unités)"><input type="number" min="1" step="1" class="num-in" data-l placeholder="${r.stack}" value="${e(k.l)}"></td>
      <td data-label="Lots sur le panneau"><input type="number" min="0" step="1" class="num-in" data-p value="${e(k.p)}"></td>
      <td data-label="Tonneau (stacks + unités en vrac)"><div class="row" style="flex-wrap:nowrap;gap:4px"><input type="number" min="0" step="1" class="num-in" style="width:84px" data-s placeholder="stacks" value="${e(k.s)}"><b>+</b><input type="number" min="0" step="1" class="num-in" style="width:84px" data-x placeholder="unités" value="${e(k.x)}"></div></td>
      <td data-label="Total unités"><input type="number" min="0" step="1" class="num-in" data-u value="${e(k.u)}"></td>
      <td data-label="Seuil"><div class="row" style="flex-wrap:nowrap;gap:4px"><input type="number" min="0" step="any" class="num-in" style="width:72px" data-t data-thr="${r.thrStacks}" placeholder="${toUnit(r.thrStacks, r, k.tu, Number(k.l) || lotOf(r))}${r.thrAuto ? ' (auto)' : ''}" value="${e(k.t)}"><select data-tu class="field" style="width:auto;padding:6px">${uOpts(k.tu)}</select></div></td></tr>`; };
  function invRows() {
    snapInv();
    const q = nz(val('iq')), only = $('#only').checked; UI.scount = only;
    const L = RES.filter(r => (UI.icat === 'all' || r.cat === UI.icat) && (!q || nm(r.name).includes(q)) && (!only || r.status === 'todo' || INV[r.name])).sort(byCat);
    let last = null, html = '';
    for (const r of L) {
      if (r.cat !== last) { last = r.cat; const g = L.filter(x => x.cat === r.cat); html += `<tr class="cat-row"><td colspan="7">${catLabel(r.cat)} <span class="muted">· ${g.length} bloc${g.length > 1 ? 's' : ''}, ${g.filter(x => x.status === 'todo').length} pas comptés</span></td></tr>`; }
      html += rowHtml(r);
    }
    $('#inv-body').innerHTML = html || `<tr><td colspan="7" class="empty">Aucun bloc.</td></tr>`;
  }
  const invAfter = () => {
    invRows(); $('#iq').oninput = invRows; $('#only').onchange = invRows; $('#ct').oninput = () => { $('#ct').dataset.m = '1'; };
    $('#inv-body').oninput = ev => { const tr = ev.target.closest('tr'); if (!tr || !tr.dataset.n) return; tr.dataset.dirty = '1'; const k = +tr.dataset.k, g = x => $('[data-' + x + ']', tr);
      if (!tr.dataset.ts) tr.dataset.ts = Date.now();
      if (ev.target.hasAttribute('data-tu')) { const ti = g('t'), nu = ev.target.value, old = nu === 'lot' ? 'stack' : 'lot', lt = Number(g('l').value) || k;
        if (ti.value !== '') ti.value = String(toUnit(fromUnit(Number(ti.value), { stack: k }, old, lt), { stack: k }, nu, lt)); const th = Number(ti.dataset.thr); ti.placeholder = toUnit(th, { stack: k }, nu, lt) + (ti.placeholder.includes('auto') ? ' (auto)' : ''); return; }
      if (ev.target.hasAttribute('data-u') || ev.target.hasAttribute('data-t')) return;
      if (!tr.dataset.ts) tr.dataset.ts = Date.now(); const lot = Number(g('l').value) || k, p = g('p').value, s = g('s').value, x = g('x').value;
      g('u').value = (p === '' && s === '' && x === '') ? '' : String(Math.round((Number(p) || 0) * lot + (Number(s) || 0) * k + (Number(x) || 0))); };
  };
  function saveCount() {
    const manual = $('#ct').dataset.m === '1', T0 = new Date(val('ct')).getTime(); if (manual && !T0) return toast('❌ Choisis une date de comptage.');
    snapInv(); let n = 0;
    for (const name of Object.keys(INV)) {
      const v = INV[name], d = { n: name }; let ch = false;
      if (v.l !== '' && Number(v.l) !== (S.blocks[name] || {}).lot) { d.lot = Number(v.l); ch = true; }
      const b0 = S.blocks[name] || {}, k = (resOf(name) || {}).stack || 1, lot = Number(v.l) || k;
      const pf = prefill(b0, k), moved = v.p !== pf.p || v.s !== pf.s || v.x !== pf.x;
      if (v.u !== '' && Number(v.u) >= 0 && (b0.count == null || Number(v.u) !== b0.count || moved)) { d.count = Number(v.u); d.countT = manual ? T0 : (v.ts || Date.now()); ch = true;
        const p = Number(v.p) || 0, s = Number(v.s) || 0, x = Number(v.x) || 0, det = (v.p !== '' || v.s !== '' || v.x !== '') && Math.round(p * lot + s * k + x) === d.count;
        d.bp = det ? p : null; d.bs = det ? s : null; d.bx = det ? x : null; }
      if (v.tu !== (b0.thu === 'lot' ? 'lot' : 'stack')) { d.thu = v.tu === 'lot' ? 'lot' : null; ch = true; }
      if (v.t !== '' && Number(v.t) >= 0) { const st = r2(fromUnit(Number(v.t), { stack: k }, v.tu, lot)); if (b0.threshold == null || Math.abs(st - b0.threshold) > 0.005) { d.threshold = st; ch = true; } }
      if (ch) { emit('block', d); n++; }
    }
    INV = {}; INVOPEN = false; commit(n ? `✅ ${n} bloc(s) enregistré(s)` : 'Rien n\'a changé');
  }

  P.commande = () => {
    if (!RES.length) return hero();
    const L = RES.filter(r => r.status === 'order' || r.status === 'watch').sort((a, b) => RANK[a.status] - RANK[b.status] || a.fill - b.fill);
    const need = L.filter(r => r.rest > 0), tot = need.reduce((s, r) => s + r.restStacks, 0), todo = counts().todo;
    const pend = S.orders.filter(o => !o.rt).sort((a, b) => a.t - b.t), done = S.orders.filter(o => o.rt).sort((a, b) => b.rt - a.rt).slice(0, 30);
    const st = o => { const r = resOf(o.bloc); return r ? nf1.format(o.q / r.stack) : '?'; };
    return `<div class="grid g4"><div class="card kpi red"><small>Blocs à commander</small><b>${need.length}</b><span>${need.filter(r => r.status === 'order').length} urgents</span></div><div class="card kpi gold"><small>Reste à commander</small><b>${fmt(tot)} stacks</b><span>≈ ${nf1.format(tot / 54)} double-coffres</span></div><div class="card kpi violet"><small>En attente de réception</small><b>${pend.length}</b><span>commande(s) passée(s)</span></div><div class="card kpi grey"><small>Pas encore comptés</small><b>${fmt(todo)}</b><span>invisibles dans cette liste</span></div></div>
    <div class="card mt"><div class="row"><h2 class="sp">🛒 Liste de courses</h2><button class="btn" data-act="copy-order">📋 Copier la liste</button></div><p class="hint">Quantité = ce qu'il faut pour remplir le shop au maximum (${S.settings.maxStacks} stacks), moins ce qui est déjà commandé.</p>
    ${L.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Bloc</th><th class="num">En stock</th><th class="num">Déjà en commande (stacks)</th><th class="num">À commander (stacks)</th><th class="num">À commander (unités)</th><th>État</th><th></th></tr></thead><tbody>${L.map(r => `<tr class="r-${r.status}"><td><span class="name" data-block="${e(r.name)}">${bn(r.name)}</span><span class="sub">${catLabel(r.cat)}</span></td><td class="num">${fmt(r.stock)}</td><td class="num">${r.pending ? nf1.format(r.pending / r.stack) : '—'}</td><td class="num"><b>${r.rest ? fmt(r.restStacks) : '—'}</b></td><td class="num">${r.rest ? fmt(r.rest) : '—'}</td><td>${r.rest || !r.pending ? tag(r.status) : '<span class="tag recount">Déjà commandé</span>'}</td><td class="right">${r.rest ? `<button class="btn sm" data-act="quick-order" data-n="${e(r.name)}" data-q="${r.rest}">Commandé</button> ` : ''}<button class="btn sm" data-act="quick-refill" data-n="${e(r.name)}" data-q="${r.toOrderUnits}">J'ai rempli</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">🎉 Rien à commander.${todo ? ' (Compte tes blocs pour que le site puisse t\'alerter.)' : ''}</div>`}</div>
    <div class="card mt"><h2>📦 Commandes aux fournisseurs</h2><p class="hint">Note ce que tu as commandé. Le stock n'augmente qu'une fois la commande marquée « Reçue » : c'est à ce moment-là que tu notes le prix payé.</p>
    <div class="row"><input id="ob" list="dl-b" placeholder="Bloc" class="search"><input id="oq" type="number" min="1" class="num-in" placeholder="Quantité"><select id="ou"><option value="s">stacks</option><option value="u">unités</option></select><input id="of" placeholder="Fournisseur (facultatif)"><input id="on" placeholder="Note (facultatif)"><button class="btn primary" data-act="add-order">Ajouter la commande</button></div>
    <h3 style="margin:18px 0 8px;font-size:15px">⏳ En attente de réception</h3>
    ${pend.length ? `<table class="tbl"><thead><tr><th>Passée le</th><th>Bloc</th><th class="num">Stacks</th><th class="num">Unités</th><th class="num">Prix payé (g)</th><th>Fournisseur</th><th>Note</th><th></th></tr></thead><tbody>${pend.map(o => `<tr><td>${dFmt(o.t)}${o.who ? '<span class="sub">par ' + e(o.who) + '</span>' : ''}</td><td><span class="name" data-block="${e(o.bloc)}">${bn(o.bloc)}</span></td><td class="num">${st(o)}</td><td class="num">${fmt(o.q)}</td><td class="num"><input class="num-in recv-cost" type="number" min="0" step="any" data-id="${o.id}" placeholder="Prix payé (g)" title="Note le prix à la réception, puis clique sur Reçue"></td><td>${e(o.fo)}</td><td>${e(o.note)}</td><td class="right"><button class="btn sm primary" data-act="order-recv" data-id="${o.id}">✔ Reçue</button> <button class="btn sm danger" data-act="order-del" data-id="${o.id}" title="Supprimer">✕</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucune commande en attente.</div>'}
    ${done.length ? `<h3 style="margin:18px 0 8px;font-size:15px">✅ Déjà reçues</h3><table class="tbl"><thead><tr><th>Reçue le</th><th>Bloc</th><th class="num">Unités</th><th class="num">Coût (g)</th><th>Fournisseur</th><th></th></tr></thead><tbody>${done.map(o => `<tr><td>${dFmt(o.rt)}${o.rwho ? '<span class="sub">par ' + e(o.rwho) + '</span>' : ''}</td><td>${bn(o.bloc)}</td><td class="num">${fmt(o.q)}</td><td class="num">${costIn(o.id, o.cost)}</td><td>${e(o.fo)}</td><td class="right"><button class="btn sm" data-act="order-undo" data-id="${o.id}" title="Remet la commande en attente et retire le stock ajouté">↩ Annuler la réception</button></td></tr>`).join('')}</tbody></table>` : ''}</div>
    <div class="card mt"><h2>📒 Journal des réapprovisionnements</h2><p class="hint">Quand tu remets des blocs dans un shop (sans commande), note-le ici pour que le stock soit mis à jour, avec ce que ça t'a coûté en or : ça sert à calculer ton vrai bénéfice. Les commandes reçues apparaissent aussi ici.</p>
    <div class="row"><input id="rf-b" list="dl-b" placeholder="Bloc" class="search"><datalist id="dl-b">${RES.map(r => `<option value="${e(r.name)}" label="${e(frn(r.name))}">`).join('')}</datalist><input id="rf-q" type="number" min="1" class="num-in" placeholder="Quantité"><select id="rf-u"><option value="s">stacks</option><option value="u">unités</option></select><input id="rf-c" type="number" min="0" step="any" class="num-in" placeholder="Coût total (g)"><input id="rf-n" placeholder="Note (facultatif)"><button class="btn primary" data-act="add-refill">Ajouter</button></div>
    <div class="mt">${S.refills.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Bloc</th><th class="num">Unités</th><th class="num">Coût (g)</th><th>Note</th><th></th></tr></thead><tbody>${S.refills.slice().sort((a, b) => b.t - a.t).slice(0, 100).map(r => `<tr><td>${dFmt(r.t)}${r.who ? '<span class="sub">par ' + e(r.who) + '</span>' : ''}</td><td>${bn(r.bloc)}</td><td class="num">${fmt(r.q)}</td><td class="num">${costIn(r.id, r.cost)}</td><td>${e(r.note)}</td><td><button class="btn sm danger" data-act="del-refill" data-id="${r.id}">✕</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucun réapprovisionnement noté.</div>'}</div></div>`;
  };
  function addRefill(name, q, note, cost) {
    const r = resOf(name); if (!r) return toast('❌ Bloc inconnu : ajoute-le d\'abord dans Réglages.');
    if (!(q > 0)) return toast('❌ Quantité invalide.');
    emit('refill', { id: newId(), bloc: name, q: Math.round(q), note: note || '', cost: costVal(cost), t: Date.now() }); commit('✅ Réapprovisionnement noté');
  }
  function moveCat(id, d) { const o = catOrder(), i = o.indexOf(id), j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; emit('settings', { catOrder: o }); commit(); }
  function addOrder(name, q, fo, note, cost) {
    if (!resOf(name)) return toast('❌ Bloc inconnu : ajoute-le d\'abord dans Réglages.');
    if (!(q > 0)) return toast('❌ Quantité invalide.');
    emit('order', { id: newId(), bloc: name, q: Math.round(q), fo: fo || '', note: note || '', cost: costVal(cost), t: Date.now() }); commit('✅ Commande notée (en attente)');
  }
  function recvOrder(id) { const o = S.orders.find(x => x.id === id); if (!o || o.rt) return; const ci = document.querySelector('.recv-cost[data-id="' + id + '"]'), cost = ci ? costVal(ci.value) : null;
    emit('order_recv', { id, rt: Date.now(), rid: newId(), cost }); commit(cost == null ? '✅ Reçue : le stock est mis à jour (pense à noter le prix)' : '✅ Reçue : stock mis à jour, prix noté'); }
  function undoOrder(id) { if (!S.orders.some(x => x.id === id)) return; emit('order_undo', { id }); commit('↩ Commande remise en attente'); }

  /* --- Historique du stock (reconstitué depuis le dernier comptage) --- */
  function dayKeys(from, to) { const out = [], d = new Date(from), e = new Date(to); d.setHours(0, 0, 0, 0); e.setHours(0, 0, 0, 0); for (; d <= e; d.setDate(d.getDate() + 1)) out.push(C.dayKey(d.getTime())); return out; }
  function stockSeries(r, days) {
    if (!r.hasCount || !r.countT || r.live) return null;
    const delta = new Map(), add = (t, v) => { const k = C.dayKey(t); delta.set(k, (delta.get(k) || 0) + v); };
    (BYB.get(r.name) || []).forEach(l => { if (l.t > r.countT) add(l.t, l.ty === 'A' ? l.q : -l.q); });
    S.refills.forEach(x => { if (x.bloc === r.name && x.t > r.countT) add(x.t, x.q); });
    const end = Math.max(Date.now(), r.countT), fk = C.dayKey(end - days * DAY), keys = [], vals = []; let st = Number(S.blocks[r.name].count);
    for (const k of dayKeys(r.countT, end)) { st += delta.get(k) || 0; if (k >= fk) { keys.push(k); vals.push(st); } }
    return { keys, vals };
  }
  function stockHistory(days) {
    const m = new Map();
    for (const r of RES) { const s2 = stockSeries(r, days); if (!s2) continue; s2.keys.forEach((k, i) => { let a = m.get(k); if (!a) m.set(k, a = { n: 0, u: 0, f: 0 }); a.n++; if (s2.vals[i] <= r.thrUnits) a.u++; a.f += Math.min(1, Math.max(0, s2.vals[i] / r.maxUnits)); }); }
    const keys = Array.from(m.keys()).sort();
    return { keys, under: keys.map(k => Math.round(m.get(k).u / m.get(k).n * 100)), fill: keys.map(k => Math.round(m.get(k).f / m.get(k).n * 100)) };
  }
  function catRows(A) {
    const bm = new Map(Array.from(A.blocks.values()).map(b => [b.name, b]));
    return catOrder().map(id => { const bl = RES.filter(r => r.cat === id); if (!bl.length) return null; let v = 0, qv = 0, ba = 0, rc = 0; const from = periodFrom(); for (const r of bl) { const x = bm.get(r.name); if (x) { v += x.v; qv += x.qv; ba += x.a; } S.refills.forEach(f => { if (f.bloc === r.name && f.t >= from && f.cost) rc += f.cost; }); }
      const cnt = bl.filter(r => r.stock != null);
      return { id, n: bl.length, counted: cnt.length, stacks: cnt.reduce((a, r) => a + Math.max(0, r.stacks), 0), v, qv, rc, profit: v - ba - rc, order: bl.filter(r => r.status === 'order').length, watch: bl.filter(r => r.status === 'watch').length, ok: bl.filter(r => r.status === 'ok').length }; }).filter(Boolean);
  }
  function catSection(A) {
    const rows = catRows(A);
    return `<h2 style="margin:26px 0 12px;font-size:19px">🗂️ Par type de bloc</h2><div class="grid g2">${cc('t-sales', '💰 Ventes par type', 'Or encaissé sur la période choisie', 'tall')}${cc('t-state', '🚦 État du stock par type', 'Nombre de blocs', 'tall')}</div>
    <div class="card mt"><div class="scroll"><table class="tbl"><thead><tr><th>Type</th><th class="num">Blocs</th><th class="num">Comptés</th><th class="num">Stacks en stock</th><th class="num">Ventes (période)</th><th class="num">Réappros (période)</th><th class="num">Bénéfice (période)</th><th class="num">À commander</th></tr></thead><tbody>${rows.map(r => `<tr><td><span class="name" data-act="cat-go" data-c="${r.id}">${catLabel(r.id)}</span></td><td class="num">${r.n}</td><td class="num">${r.counted}</td><td class="num">${r.counted ? fmt(r.stacks) : '—'}</td><td class="num">${gold(r.v)}</td><td class="num">${r.rc ? gold(r.rc) : '—'}</td><td class="num" style="color:var(--${r.profit < 0 ? 'red' : 'green'},inherit)">${gold(r.profit)}</td><td class="num">${r.order ? '<span class="tag order">' + r.order + '</span>' : '—'}</td></tr>`).join('')}</tbody></table></div></div>
    <h2 style="margin:26px 0 12px;font-size:19px">💰 Ventes et achats</h2>`;
  }

  function stockSection() {
    const c = counts(), counted = RES.filter(r => r.stock != null);
    if (!counted.length) return `<div class="callout mt">📦 <b>État du stock :</b> les statistiques de stock apparaîtront dès que tu auras compté quelques blocs (page Stock, bouton « Faire l'inventaire »).</div>`;
    const fill = counted.reduce((a, r) => a + Math.min(1, Math.max(0, r.fill)), 0) / counted.length, tot = counted.reduce((a, r) => a + Math.max(0, r.stacks), 0), out = counted.filter(r => r.stock <= 0).length;
    return `<h2 style="margin:26px 0 12px;font-size:19px">📦 État du stock (aujourd'hui)</h2>
    <div class="grid g5">${kpi('green', 'Blocs comptés', fmt(counted.length), `sur ${fmt(RES.length)} blocs`)}${kpi('', 'Remplissage moyen', Math.round(fill * 100) + ' %', 'des shops comptés')}${kpi('gold', 'Stacks en stock', fmt(tot), `≈ ${nf1.format(tot / 54)} double-coffres`)}${kpi('red', 'Sous le seuil', fmt(c.order), `${fmt(c.watch)} à surveiller`)}${kpi('grey', 'En rupture', fmt(out), 'stock à zéro ou moins')}</div>
    <div class="grid g2 mt">${cc('s-status', '🥧 Répartition des blocs', 'Par état')}${cc('s-risk', '⏳ Les plus proches de la rupture', 'Jours de stock restants, d\'après les ventes des 30 derniers jours')}${cc('s-hist', '📉 Part des blocs sous le seuil', 'Dans le temps, en % des blocs comptés (se construit au fil des comptages)')}${cc('s-fill', '📊 Remplissage moyen', 'Dans le temps, en % de la capacité')}</div>
    `;
  }

  /* --- Statistiques --- */
  const PER = [[7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [0, 'Tout']];
  const costVal = s => { s = String(s == null ? '' : s).trim().replace(',', '.'); return s === '' ? null : Math.max(0, Number(s) || 0); };
  const costIn = (id, c) => `<input class="num-in cost-in" type="number" min="0" step="any" data-id="${id}" value="${c == null ? '' : c}" placeholder="—" title="Coût total en or">`;
  const sumCost = arr => arr.reduce((s, x) => s + (x.cost || 0), 0);
  const periodFrom = () => UI.period ? LAST - UI.period * DAY : 0;

  /* ---------- Chiffres marquants : records, tendances, fidélité ---------- */
  const dnum = k => Math.round(Date.parse(k + 'T00:00:00Z') / DAY);
  function streaks(dl) {
    let best = 0, bEnd = 0, cur = 0, prev = null;
    for (const d of dl) { const n = dnum(d.k); cur = prev !== null && n === prev + 1 ? cur + 1 : 1; if (cur > best) { best = cur; bEnd = d.t; } prev = n; }
    return { best, bEnd, cur: dl.length && dnum(dl[dl.length - 1].k) >= dnum(C.dayKey(LAST)) - 1 ? cur : 0 };
  }
  const pctD = (a, b) => b > 0 ? Math.round((a - b) / b * 100) : null;
  const trend = (a, b) => { const p = pctD(a, b); return p == null ? '—' : (p > 0 ? '+' : '') + p + ' %'; };
  const bkey = t => UI.bucket === 'month' ? C.dayKey(t).slice(0, 7) : C.dayKey(C.weekStart(t).getTime());
  const blabel = k => UI.bucket === 'month' ? k : k.slice(8) + '/' + k.slice(5, 7);
  const margeOf = A => Array.from(A.blocks.values()).filter(b => b.qv > 0 && b.qa > 0).map(b => { const ps = b.v / b.qv, pb = b.a / b.qa; return { name: b.name, ps, pb, m: ps - pb, pct: pb > 0 ? (ps - pb) / pb : 0, tot: (ps - pb) * b.qv }; }).sort((x, y) => y.tot - x.tot);
  const margeTbl = A => { const L = margeOf(A).slice(0, 15); return L.length ? `<div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>Bloc</th><th class="num">Vendu à</th><th class="num">Racheté à</th><th class="num">Marge</th><th class="num">Marge totale</th></tr></thead><tbody>${L.map(r => `<tr><td><span class="name" data-block="${e(r.name)}">${bn(r.name)}</span></td><td class="num">${nf2.format(r.ps)} g</td><td class="num">${nf2.format(r.pb)} g</td><td class="num">${r.m >= 0 ? '+' : ''}${Math.round(r.pct * 100)} %</td><td class="num">${gold(r.tot)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Pas encore de bloc à la fois vendu et racheté.</div>'; };
  const topTbl = rows => `<div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>Date</th><th>Joueur</th><th>Bloc</th><th class="num">Quantité</th><th class="num">Total</th></tr></thead><tbody>${rows.map(l => `<tr><td>${dFmt(l.t)}</td><td><span class="name" data-player="${e(l.p)}">${e(l.p)}</span></td><td><span class="name" data-block="${e(l.b)}">${bn(l.b)}</span></td><td class="num">${fmt(l.q)}</td><td class="num">${gold(l.g)}</td></tr>`).join('')}</tbody></table></div>`;
  function recOf(L) {
    const k = UI.period + '|' + UI.bucket; if (STA.rk === k && STA.rec) return STA.rec;
    const Vs = L.filter(l => l.ty === 'V'), As = L.filter(l => l.ty !== 'V'), top = arr => arr.slice().sort((a, b) => b.g - a.g).slice(0, 10);
    const bins = [[0, 50, 'moins de 50 g'], [50, 200, '50 à 200 g'], [200, 500, '200 à 500 g'], [500, 1000, '500 g à 1 000 g'], [1000, 2500, '1 000 à 2 500 g'], [2500, Infinity, 'plus de 2 500 g']], hist = bins.map(() => 0);
    Vs.forEach(l => { hist[bins.findIndex(b => l.g >= b[0] && l.g < b[1])]++; });
    const tot = new Map(), cnt = new Map(); Vs.forEach(l => { tot.set(l.p, (tot.get(l.p) || 0) + l.g); cnt.set(l.p, (cnt.get(l.p) || 0) + 1); });
    const cl = Array.from(tot.values()).sort((a, b) => b - a), sum = cl.reduce((s, x) => s + x, 0), loy = [0, 0, 0, 0];
    cnt.forEach(n => { loy[n === 1 ? 0 : n <= 5 ? 1 : n <= 20 ? 2 : 3]++; });
    const first = new Map(); ALL.players.forEach(p => first.set(p.name, p.first)); const fl = new Map(); let newN = 0; const seenNew = new Set();
    for (const l of L) { if (!l.p) continue; const kk = bkey(l.t); let x = fl.get(kk); if (!x) fl.set(kk, x = { k: kk, act: new Set(), nw: new Set() }); x.act.add(l.p); if (bkey(first.get(l.p)) === kk) x.nw.add(l.p); }
    const from = periodFrom(); ALL.players.forEach(p => { if (p.first > from && (!UI.period || p.last > from)) newN++; });
    return (STA.rk = k, STA.rec = { mv: top(Vs)[0], ma: top(As)[0], topV: top(Vs), topA: top(As), bins, hist, nCli: cl.length, top1: sum ? cl[0] / sum : 0, top10: sum ? cl.slice(0, 10).reduce((s, x) => s + x, 0) / sum : 0, loy, newN, flow: Array.from(fl.values()).sort((x, y) => x.k < y.k ? -1 : 1) });
  }
  function prevOf() {
    if (!UI.period) return null; const k = 'pv' + UI.period; if (STA.pvk === k) return STA.pv;
    const from = LAST - UI.period * DAY, p0 = from - UI.period * DAY, o = { s: 0, n: 0, b: 0 };
    for (const l of LOGS) if (l.t > p0 && l.t <= from) { if (l.ty === 'V') { o.s += l.g; o.n++; } else o.b += l.g; }
    return (STA.pvk = k, STA.pv = o);
  }
  function winOf(d0, d1) { const o = { s: 0, b: 0, n: 0, who: new Set(), cl: new Map(), bl: new Map() };
    for (let i = LOGS.length - 1; i >= 0; i--) { const l = LOGS[i]; if (l.t <= LAST - d1 * DAY) break; if (l.t > LAST - d0 * DAY) continue; o.n++; if (l.p) o.who.add(l.p);
      if (l.ty === 'V') { o.s += l.g; o.cl.set(l.p, (o.cl.get(l.p) || 0) + l.g); o.bl.set(l.b, (o.bl.get(l.b) || 0) + l.g); } else o.b += l.g; }
    return o; }
  const bestOf = m => { let k = null, v = 0; m.forEach((x, n) => { if (x > v) { v = x; k = n; } }); return [k, v]; };
  function momentHtml() {
    const w1 = winOf(0, 1), w0 = winOf(1, 2), q1 = winOf(0, 7), q0 = winOf(7, 14), [cn, cv] = bestOf(q1.cl), [bnm, bv] = bestOf(q1.bl);
    const tr = (a, b) => b > 0 ? trend(a, b) + ' par rapport aux ' + 'précédents' : '&nbsp;';
    return `<h2 style="margin:26px 0 10px;font-size:18px">Ces derniers jours</h2><div class="grid g5">${kpi('green', 'Ventes sur 24 h', gold(w1.s), w0.s > 0 ? trend(w1.s, w0.s) + ' vs les 24 h d\'avant' : fmt(w1.n) + ' transactions')}${kpi('gold', 'Ventes sur 7 jours', gold(q1.s), q0.s > 0 ? trend(q1.s, q0.s) + ' vs les 7 jours d\'avant' : '')}${kpi('violet', 'Joueurs actifs (7 j)', fmt(q1.who.size), q0.who.size ? trend(q1.who.size, q0.who.size) + ' vs avant' : '')}${kpi('', 'Meilleur client (7 j)', cn ? `<span style="font-size:.7em">${e(cn)}</span>` : '—', cn ? gold(cv) + ' dépensés' : '')}${kpi('orange', 'Bloc star (7 j)', bnm ? `<span style="font-size:.6em">${bn(bnm)}</span>` : '—', bnm ? gold(bv) + ' de ventes' : '')}</div>`;
  }

  const restockIn = from => { let cost = 0, n = 0, miss = 0; S.refills.forEach(r => { if (r.t >= from) { n++; if (r.cost == null) miss++; else cost += r.cost; } }); return { cost, n, miss }; };
  /* Propriétaire d'un shop : avant l'API, tout venait des shops de Pelle_Nomme (seuls reliés au bot) */
  const ownerOf = l => l.o || (String(l.id).indexOf('api-') === 0 ? 'Inconnu' : 'Pelle_Nomme');
  const posTxt = l => l.s ? l.s.split(' ').join(' / ') : '';
  const shopTag = l => `<span class="tag ${ownerOf(l) === 'Inconnu' ? 'todo' : 'auto'}">${e(ownerOf(l))}</span>${l.s ? ` <small class="muted" title="Coordonnées du shop">${e(posTxt(l))}</small>` : ''}`;
  let OWN = null; const owners = () => OWN && OWN.n === LOGS.length ? OWN.v : (OWN = { n: LOGS.length, v: Array.from(new Set(LOGS.map(ownerOf))).sort() }).v;
  const periodLogs = () => UI.period ? (STA.pl && STA.pk === UI.period ? STA.pl : (STA.pk = UI.period, STA.pa = null, STA.pl = LOGS.filter(l => l.t > LAST - UI.period * DAY))) : LOGS;
  const analyzeP = () => { if (!UI.period) return ALL || C.analyze(LOGS); periodLogs(); return STA.pa || (STA.pa = C.analyze(STA.pl)); };
  const SECS = [['resume', 'Résumé'], ['records', 'Records'], ['stock', 'Stock'], ['types', 'Types de blocs'], ['blocs', 'Blocs'], ['joueurs', 'Joueurs'], ['shops', 'Shops'], ['affluence', 'Affluence']];
  P.stats = () => {
    if (!LOGS.length) return hero();
    const L = periodLogs(), A = analyzeP(), R = restockIn(periodFrom()), net = A.sales - A.buys - R.cost, sec = SECS.some(s => s[0] === UI.sec) ? UI.sec : 'resume';
    const rc = recOf(L), pv = prevOf(), bestD = A.dayList.reduce((b, d) => !b || d.v > b.v ? d : b, null), nd = Math.max(1, A.dayList.length), st = streaks(A.dayList);
    const kp = (cl, t, v, s) => `<div class="card kpi ${cl}"><small>${t}</small><b>${v}</b><span>${s}</span></div>`;
    const S_ = {
      resume: () => `<div class="grid g6 mt">${kp('green', 'Ventes', gold(A.sales), fmt(A.nSales) + ' transactions')}${kp('', 'Achats aux joueurs', gold(A.buys), fmt(A.nBuys) + ' transactions')}${kp('orange', 'Réappros', gold(R.cost), R.n ? fmt(R.n) + ' réappro(s)' + (R.miss ? ' · ' + R.miss + ' sans coût' : '') : 'aucun noté')}${kp(net >= 0 ? 'gold' : 'red', 'Bénéfice net', gold(net), 'ventes − achats − réappros')}${kp('violet', 'Joueurs actifs', fmt(A.players.size), 'différents')}${kp('grey', 'Panier moyen', gold(A.nSales ? A.sales / A.nSales : 0), 'par vente')}</div>
    ${!R.n ? `<div class="callout mt">💡 Note ce que coûtent tes réappros et tes commandes (menu « À commander ») : le bénéfice net tiendra alors compte de ce que tu paies aux fournisseurs.</div>` : R.miss ? `<div class="callout mt">⚠️ ${R.miss} réappro(s) sur ${R.n} n'ont pas de coût noté : le bénéfice est surestimé. Complète-les dans « À commander » → journal des réapprovisionnements.</div>` : ''}
    <div class="grid g6 mt">${kp('green', 'Évolution des ventes', pv ? trend(A.sales, pv.s) : gold(A.sales / nd), pv ? (pv.s > 0 ? 'par rapport aux ' + UI.period + ' jours d\'avant (' + gold(pv.s) + ')' : 'pas de période d\'avant') : 'de ventes par jour actif')}${kp('gold', 'Meilleur jour', bestD ? gold(bestD.v) : '—', bestD ? dShort(bestD.t) + ' · ' + fmt(bestD.nv) + ' ventes' : '')}${kp('violet', 'Plus grosse vente', rc.mv ? gold(rc.mv.g) : '—', rc.mv ? e(rc.mv.p) + ' · ' + bn(rc.mv.b) : '')}${kp('orange', 'Plus gros rachat', rc.ma ? gold(rc.ma.g) : '—', rc.ma ? e(rc.ma.p) + ' · ' + bn(rc.ma.b) : '')}${kp('', 'Joueurs par jour', nf1.format(A.dayList.reduce((s, d) => s + d.who.size, 0) / nd), 'en moyenne · ' + fmt(Math.round(A.n / nd)) + ' transactions par jour')}${kp('grey', 'Poids des 10 meilleurs clients', Math.round(rc.top10 * 100) + ' %', 'des ventes · le n°1 : ' + Math.round(rc.top1 * 100) + ' %')}</div>
    <div class="grid g2 mt"><div class="card"><h2>📈 Ventes, achats et réappros par jour</h2><p class="hint">En or (g)</p><div class="chart"><canvas id="c-day"></canvas></div></div>
    <div class="card"><h2>💵 Bénéfice cumulé</h2><p class="hint">Ventes − achats − réappros, jour après jour</p><div class="chart"><canvas id="c-net"></canvas></div></div>
    <div class="card"><div class="row"><h2 class="sp">📅 Par semaine / par mois</h2><div class="pills"><button class="pill ${UI.bucket === 'week' ? 'on' : ''}" data-act="bucket" data-b="week">Semaine</button><button class="pill ${UI.bucket === 'month' ? 'on' : ''}" data-act="bucket" data-b="month">Mois</button></div></div><p class="hint">&nbsp;</p><div class="chart"><canvas id="c-week"></canvas></div></div>${cc('c-n', 'Transactions par jour', 'Ventes du shop (vert) et achats aux joueurs (orange)')}${cc('c-bask', 'Panier moyen par jour', 'Or dépensé par vente')}${cc('c-mix', 'Que devient l\'or encaissé ?', 'Part des ventes : achats aux joueurs, réappros et bénéfice', 'tall')}</div>`,
      records: () => { const bd = A.dayList.slice().sort((x, y) => y.v - x.v).slice(0, 10), mw = A.dayList.reduce((b, d) => !b || d.who.size > b.who.size ? d : b, null), big = rc.hist.slice(4).reduce((s, x) => s + x, 0);
        return `<div class="grid g4 mt">${kp('gold', 'Plus longue série', st.best + ' j', 'jours d\'affilée avec des transactions' + (st.bEnd ? ' · fin le ' + dShort(st.bEnd) : ''))}${kp('green', 'Série en cours', st.cur + ' j', st.cur ? 'toujours active' : 'interrompue')}${kp('violet', 'Record de joueurs', mw ? fmt(mw.who.size) : '—', mw ? 'en un jour · ' + dShort(mw.t) : '')}${kp('orange', 'Grosses ventes', fmt(big), 'ventes de plus de 1 000 g')}</div>
        <div class="grid g2 mt"><div class="card"><h2>Les plus grosses ventes</h2><p class="hint">Ce que les joueurs ont payé en une seule fois.</p>${topTbl(rc.topV)}</div><div class="card"><h2>Les plus gros rachats</h2><p class="hint">Ce que le shop a payé en une seule fois à un joueur.</p>${topTbl(rc.topA)}</div></div>
        <div class="grid g2 mt"><div class="card"><h2>Les meilleurs jours</h2><p class="hint">Classés par ventes.</p><div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>Jour</th><th class="num">Ventes</th><th class="num">Achats</th><th class="num">Transactions</th><th class="num">Joueurs</th></tr></thead><tbody>${bd.map(d => `<tr><td>${dShort(d.t)}</td><td class="num">${gold(d.v)}</td><td class="num">${gold(d.a)}</td><td class="num">${fmt(d.n)}</td><td class="num">${fmt(d.who.size)}</td></tr>`).join('')}</tbody></table></div></div>${cc('r-hist', 'Taille des ventes', 'Nombre de ventes selon le montant payé')}</div>`; },
      stock: () => `${stockSection()}`,
      types: () => `${catSection(A)}`,
      blocs: () => `<div class="grid g2 mt">${cc('b-marge', 'Marge par bloc', 'Prix de vente moins prix de rachat, multiplié par les quantités vendues', 'tall')}<div class="card"><h2>Le détail des marges</h2><p class="hint">Les blocs que tu achètes aux joueurs et que tu revends.</p>${margeTbl(A)}</div></div>
    <div class="grid g2 mt"><div class="card"><h2>🏆 Blocs qui rapportent le plus</h2><p class="hint">Ventes en or</p><div class="chart tall"><canvas id="c-top"></canvas></div></div>
    <div class="card"><h2>📦 Les blocs les plus vendus (quantité)</h2>${tbl(Array.from(A.blocks.values()).sort((a, b) => b.qv - a.qv).slice(0, 15), 'block')}</div></div>`,
      joueurs: () => `<div class="grid g4 mt">${kp('green', 'Joueurs actifs', fmt(rc.nCli + 0 || A.players.size), 'ont acheté sur la période')}${kp('violet', 'Nouveaux', fmt(rc.newN), 'jamais vus avant la période')}${kp('gold', 'Fidèles', fmt(rc.loy[2] + rc.loy[3]), 'plus de 5 achats')}${kp('grey', 'Une seule fois', fmt(rc.loy[0]), 'ont acheté une seule fois')}</div>
    <div class="grid g2 mt">${cc('j-flow', 'Nouveaux joueurs et joueurs qui reviennent', 'Joueurs différents par ' + (UI.bucket === 'month' ? 'mois' : 'semaine'))}${cc('j-loy', 'Fidélité des clients', 'Combien d\'achats par joueur', 'tall')}</div>
    <div class="grid g2 mt"><div class="card"><h2>🧑 Meilleurs clients</h2><p class="hint">Or dépensé dans ton shop</p><div class="chart tall"><canvas id="c-cli"></canvas></div></div>
    <div class="card"><h2>👥 Joueurs qui vendent le plus au shop</h2><p class="hint">Ils t'apportent des blocs (achats du shop).</p>${tbl(Array.from(A.players.values()).sort((a, b) => b.a - a.a).slice(0, 15), 'player', 'a')}</div></div>
    <div class="card mt"><h2>Provenance des joueurs</h2><p class="hint">Nation, ville et ancienneté des joueurs qui ont acheté ou vendu sur la période choisie (données du serveur EarthMC).</p><div id="prov">${provInner()}</div></div>`,
      shops: () => { const OW = new Map(), SH = new Map();
        L.forEach(l => { const o = ownerOf(l); let a = OW.get(o); if (!a) OW.set(o, a = { o, v: 0, a: 0, nv: 0, na: 0, pl: new Set() }); if (l.ty === 'V') { a.v += l.g; a.nv++; } else { a.a += l.g; a.na++; } a.pl.add(l.p);
          if (l.s) { let x = SH.get(l.s); if (!x) SH.set(l.s, x = { s: l.s, o, v: 0, a: 0, n: 0, b: new Map(), t: 0 }); if (l.ty === 'V') x.v += l.g; else x.a += l.g; x.n++; x.t = Math.max(x.t, l.t); x.b.set(l.b, (x.b.get(l.b) || 0) + 1); } });
        const ow = Array.from(OW.values()).sort((x, y) => y.v - x.v), sh = Array.from(SH.values()).sort((x, y) => y.v - x.v).slice(0, 60), tot = ow.reduce((t, x) => t + x.v, 0) || 1;
        return `<div class="card mt"><h2>🏪 Par propriétaire</h2><p class="hint">Avant l'API, tout provenait des shops de Pelle_Nomme (les seuls reliés au bot). Les shops d'autres joueurs n'apparaissent qu'à partir du passage à l'API.</p>
        <div class="scroll"><table class="tbl"><thead><tr><th>Propriétaire</th><th class="num">Ventes</th><th class="num">Transactions</th><th class="num">Part des ventes</th><th class="num">Achats aux joueurs</th><th class="num">Joueurs</th></tr></thead><tbody>${ow.map(x => `<tr><td><span class="tag ${x.o === 'Inconnu' ? 'todo' : 'auto'}">${e(x.o)}</span></td><td class="num">${gold(x.v)}</td><td class="num">${fmt(x.nv)}</td><td class="num">${nf1.format(x.v / tot * 100)} %</td><td class="num">${gold(x.a)}</td><td class="num">${fmt(x.pl.size)}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card mt"><h2>📍 Les shops (depuis le passage à l'API)</h2><p class="hint">Classés par ventes. Les coordonnées sont celles du coffre. L'item le plus échangé dans ce shop est indiqué.</p>
        <div class="scroll" style="max-height:560px"><table class="tbl"><thead><tr><th>Shop</th><th>Propriétaire</th><th>Item principal</th><th class="num">Ventes</th><th class="num">Achats</th><th class="num">Transactions</th><th>Dernière</th></tr></thead><tbody>${sh.map(x => { const top = Array.from(x.b.entries()).sort((p, q) => q[1] - p[1])[0]; return `<tr><td>${e(x.s.split(' ').join(' / '))}</td><td><span class="tag ${x.o === 'Inconnu' ? 'todo' : 'auto'}">${e(x.o)}</span></td><td><span class="name" data-block="${e(top[0])}">${bn(top[0])}</span></td><td class="num">${gold(x.v)}</td><td class="num">${gold(x.a)}</td><td class="num">${fmt(x.n)}</td><td>${dShort(x.t)}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">Les coordonnées des shops arrivent avec les prochaines ventes.</td></tr>'}</tbody></table></div></div>`; },
      affluence: () => `<div class="grid g2 mt">${cc('a-hg', 'Or échangé par heure', 'Ventes (vert) et achats aux joueurs (orange), en g')}${cc('a-wg', 'Or échangé par jour de la semaine', 'Ventes (vert) et achats aux joueurs (orange), en g')}</div>
    <div class="grid g2 mt"><div class="card"><h2>🕒 Quelle heure ?</h2><p class="hint">Nombre de transactions par heure</p><div class="chart"><canvas id="c-hour"></canvas></div></div>
    <div class="card"><h2>📆 Quel jour ?</h2><p class="hint">Nombre de transactions par jour de la semaine</p><div class="chart"><canvas id="c-wd"></canvas></div></div></div>
    <div class="card mt"><h2>🔥 Heures d'affluence</h2><p class="hint">Plus c'est foncé, plus il y a de transactions.</p>${heat(A)}</div>`
    };
    return `<div class="row"><div class="pills">${PER.map(([d, l]) => `<button class="pill ${UI.period === d ? 'on' : ''}" data-act="period" data-d="${d}">${l}</button>`).join('')}</div><span class="sp"></span><span class="muted">Du ${dShort(A.first)} au ${dShort(A.last)}</span></div>
    <div class="tabs mt" role="tablist">${SECS.map(s => `<button class="tab ${sec === s[0] ? 'on' : ''}" data-act="sec" data-s="${s[0]}">${s[1]}</button>`).join('')}</div>
    ${S_[sec]()}`;
  };
  function tbl(rows, kind, f) {
    f = f || 'v'; return `<table class="tbl"><thead><tr><th>${kind === 'block' ? 'Bloc' : 'Joueur'}</th><th class="num">${kind === 'block' ? 'Quantité' : 'Or'}</th><th class="num">${kind === 'block' ? 'Or' : 'Transactions'}</th></tr></thead><tbody>${rows.map(r => `<tr><td><span class="name" data-${kind}="${e(r.name)}">${bn(r.name)}</span></td><td class="num">${kind === 'block' ? fmt(r.qv) : gold(r[f])}</td><td class="num">${kind === 'block' ? gold(r.v) : fmt(r.n)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">—</td></tr>'}</tbody></table>`;
  }
  function heat(A) {
    const mx = Math.max(1, ...A.heat.flat()), D = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    let h = '<div class="heat"><div class="h"></div>' + Array.from({ length: 24 }, (_, i) => `<div class="h">${i % 3 === 0 ? i + 'h' : ''}</div>`).join('');
    A.heat.forEach((row, w) => { h += `<div class="h" style="justify-content:start">${D[w]}</div>` + row.map((v, i) => `<div title="${D[w]} ${i}h : ${v} transactions" style="background:rgba(45,110,223,${v ? 0.08 + 0.92 * v / mx : 0.04})"></div>`).join(''); });
    return h + '</div>';
  }

  /* Pseudos changés : alias saisis à la main (partagés) + alias trouvés automatiquement par UUID (le script voit que le pseudo a changé) */
  function aliasMap() {
    const m = Object.create(null);
    for (const k in PL) { const x = PL[k]; if (x && x.f && x.n && x.n.toLowerCase() !== k) m[k] = x.n; }
    const s = S.aliases || {}; for (const k in s) m[k] = s[k];
    for (const k in m) { let t = m[k], n = 0; while (m[t.toLowerCase()] && n++ < 5) t = m[t.toLowerCase()]; m[k] = t; }
    return m;
  }
  const aliasCheck = () => { const al = aliasMap(); if (Object.keys(al).map(k => k + '>' + al[k]).join('|') !== ALSIG) { recompute(); if (!busy()) render(); } };
  /* ---------- Provenance des joueurs (API EarthMC, via le script Google : la clé n'est jamais dans le site) ---------- */
  let PLST = { busy: false, err: '', tried: false }, PLLOAD = false;
  const PLTTL = 6 * 3600 * 1000;
  async function plLoad() { if (PLLOAD) return; PLLOAD = true; const s = await IDB.get('players'); if (s && s.m) { PL = s.m; aliasCheck(); } }
  const plSave = () => IDB.set('players', { m: PL });
  async function ensurePlayers() {
    await plLoad(); if (PLST.busy || !syncOn() || !ALL) return;
    const now = Date.now(), want = Array.from(ALL.players.keys()).filter(n => { const x = PL[n.toLowerCase()]; return !x || now - (x.c || 0) > PLTTL; });
    if (!want.length) return; PLST = { busy: true, err: '', tried: true, total: want.length, got: 0 };
    try {
      for (let it = 0; it < 60; it++) {
        const todo = want.filter(n => { const x = PL[n.toLowerCase()]; return !x || now - (x.c || 0) > PLTTL; }).slice(0, 400); if (!todo.length) break;
        const r = await fetch(SY.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code: SY.code, players: todo }) });
        const tx = await r.text(); let j; try { j = JSON.parse(tx); } catch (_) { PLST.err = 'scripthtml'; PLST.msg = tx.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160); break; }
        if (j.error) throw new Error('code'); if (j.api === 'script') { PLST.err = 'script'; PLST.msg = j.msg || ''; break; }
        if (!j.players) { PLST.err = 'oldscript'; break; }
        const c = Date.now(); let n = 0; for (const k in j.players) { PL[k] = Object.assign({ c }, j.players[k]); n++; }
        PLST.got = want.filter(x => PL[x.toLowerCase()]).length; refreshProv();
        if (j.api === 'limite') { PLST.err = ''; await new Promise(ok => setTimeout(ok, 20000)); continue; }
        if (j.api) { PLST.err = j.api; break; }
        if (!n) break; if (!j.pending) break;
        await new Promise(ok => setTimeout(ok, 300));
      }
    } catch (_) { PLST.err = PLST.err || 'reseau'; }
    PLST.busy = false; plSave(); aliasCheck(); refreshProv();
  }
  const plCard = n => { const x = PL[n.toLowerCase()]; if (x && x.f) return `<p style="margin-top:8px"><b>${e(x.na || 'Sans nation')}</b>${x.v ? ' · ' + e(x.v) : ''} · inscrit sur le serveur depuis ${ancien(x.r)} (${dShort(x.r)}) · vu ${ilya(x.l)}</p>`; return x ? '<p class="muted" style="margin-top:8px">Joueur introuvable sur EarthMC (pseudo changé ?)</p>' : syncOn() ? '<p class="muted" id="pl-one" style="margin-top:8px">Infos EarthMC en cours de chargement…</p>' : ''; };
  async function plOne(name) {
    await plLoad(); const k = name.toLowerCase(), x = PL[k]; if (!syncOn() || (x && Date.now() - (x.c || 0) < PLTTL) || PLST.busy) return;
    try { const r = await fetch(SY.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code: SY.code, players: [name] }) }); const j = await r.json();
      if (j.players && j.players[k]) { PL[k] = Object.assign({ c: Date.now() }, j.players[k]); plSave(); aliasCheck(); if (cur === 'profil' && !busy()) render(); }
      else { const el = $('#pl-one'); if (el) el.textContent = j.api === 'nokey' ? 'Clé EarthMC non configurée dans le script.' : 'Infos EarthMC pas encore disponibles.'; } } catch (_) { const el = $('#pl-one'); if (el) el.textContent = 'Infos EarthMC indisponibles pour le moment.'; }
  }
  const ancien = t => { if (!t) return '—'; const m = Math.max(0, Math.floor((Date.now() - t) / 2629800000)), y = Math.floor(m / 12), r = m % 12; return y ? y + ' an' + (y > 1 ? 's' : '') + (r ? ' ' + r + ' mois' : '') : r ? r + ' mois' : 'moins d\'un mois'; };
  const ilya = t => { if (!t) return '—'; const d = Math.floor((Date.now() - t) / DAY); return d < 1 ? 'aujourd\'hui' : d < 31 ? 'il y a ' + d + ' j' : d < 365 ? 'il y a ' + Math.floor(d / 30) + ' mois' : 'il y a ' + Math.floor(d / 365) + ' an' + (d >= 730 ? 's' : ''); };
  const PV_SORT = { old: 'Plus anciens d\'abord', new: 'Plus récents d\'abord', spend: 'Ceux qui achètent le plus', sell: 'Ceux qui vendent le plus', seen: 'Dernière connexion', az: 'Nom (A → Z)' };
  function manualAliases() { const s = S.aliases || {}, ks = Object.keys(s); return ks.length ? `<h3 style="margin:22px 0 8px">Pseudos associés à la main (${ks.length})</h3><div class="pills">${ks.map(k => `<span class="pill">${e(k)} → ${e(s[k])} <a href="#" data-act="alias-del" data-n="${e(k)}" title="Retirer">✕</a></span>`).join('')}</div>` : ''; }
  function provInner() {
    if (!LOGS.length) return '<div class="empty">Pas encore de données.</div>';
    const A = analyzeP(), list = Array.from(A.players.values()).map(p => Object.assign({ x: PL[p.name.toLowerCase()] }, p)), known = list.filter(p => p.x && p.x.f);
    const msg = { nokey: 'La clé API n\'est pas encore enregistrée dans le script Google (Paramètres du projet → Propriétés du script → <b>EMC_KEY</b>).', cle: 'L\'API refuse la clé : vérifie qu\'elle est bien copiée dans la propriété EMC_KEY du script.', limite: 'Limite de requêtes atteinte : on réessaiera tout seul plus tard.', erreur: 'L\'API EarthMC ne répond pas bien pour le moment, on réessaiera.', reseau: 'Le script Google ne répond pas, on réessaiera.', oldscript: 'Le script Google doit être mis à jour (nouvelle version du fichier).', script: 'Le script Google a une erreur : ' + e(PLST.msg || '?'), scripthtml: 'Le script Google a répondu une page d\'erreur au lieu des données. Message : ' + e(PLST.msg || '?') + ' (souvent : il faut autoriser le script, lance la fonction tester_api dans l\'éditeur, puis redéploie une nouvelle version).' }[PLST.err] || '';
    const status = !syncOn() ? 'Le partage en équipe est nécessaire pour cette section.' : msg ? `<div class="callout warn">${msg}</div>` : PLST.busy ? `Récupération des infos… ${fmt(PLST.got || 0)} / ${fmt(PLST.total || 0)} joueurs` : '';
    if (!known.length) return (status ? `<p class="hint">${status}</p>` : '') + (PLST.busy || msg ? '' : '<div class="empty">Les infos des joueurs arrivent…</div>');
    const na = new Map(), tw = new Map(); let spendAll = 0;
    for (const p of list) { const x = p.x && p.x.f ? p.x : null, nn = x ? (x.na || 'Sans nation') : (p.x ? 'Introuvables' : 'En attente'), tt = x && x.v ? x.v + (x.na ? ' (' + x.na + ')' : '') : null;
      const r = na.get(nn) || na.set(nn, { name: nn, n: 0, v: 0, a: 0 }).get(nn); r.n++; r.v += p.v; r.a += p.a; spendAll += p.v;
      if (tt) { const q = tw.get(tt) || tw.set(tt, { name: tt, n: 0, v: 0, a: 0 }).get(tt); q.n++; q.v += p.v; q.a += p.a; } }
    const grp = (m, lim, lab) => { const L = Array.from(m.values()).sort((a, b) => b.v - a.v || b.n - a.n).slice(0, lim); return `<table class="tbl"><thead><tr><th>${lab}</th><th class="num">Joueurs</th><th class="num">Achète au shop</th><th class="num">Vend au shop</th><th style="width:20%">Part des achats</th></tr></thead><tbody>${L.map(r => `<tr><td><b>${e(r.name)}</b></td><td class="num">${fmt(r.n)}</td><td class="num">${gold(r.v)}</td><td class="num">${gold(r.a)}</td><td><div class="bar"><i style="width:${spendAll ? Math.max(2, Math.round(r.v / spendAll * 100)) : 0}%"></i></div></td></tr>`).join('')}</tbody></table>`; };
    const lost = list.filter(p => p.x && !p.x.f), nats = Array.from(new Set(known.map(p => p.x.na || 'Sans nation'))).sort((a, b) => a.localeCompare(b)).concat(lost.length ? ['Introuvables'] : []), nat = nats.includes(UI.pvn) ? UI.pvn : 'all';
    let rows = nat === 'all' ? known : nat === 'Introuvables' ? lost : known.filter(p => (p.x.na || 'Sans nation') === nat);
    const K = { old: p => p.x.r || Infinity, new: p => -(p.x.r || 0), spend: p => -p.v, sell: p => -p.a, seen: p => -(p.x.l || 0), az: p => p.name.toLowerCase() };
    const sk = UI.pvs in K ? UI.pvs : 'old'; rows = rows.slice().sort((a, b) => { const x = K[sk](a), y = K[sk](b); return x < y ? -1 : x > y ? 1 : 0; });
    const lim = UI.pvl || 40;
    return `${status ? `<p class="hint">${status}</p>` : ''}<h3 style="margin-bottom:8px">Nations</h3><div class="scroll" style="max-height:none">${grp(na, 10, 'Nation')}</div><h3 style="margin:22px 0 8px">Villes</h3><div class="scroll" style="max-height:none">${grp(tw, 10, 'Ville')}</div>
    <h3 style="margin:22px 0 8px">Les joueurs un par un</h3><div class="row" style="margin-bottom:10px"><select id="pv-s">${Object.entries(PV_SORT).map(([k, v]) => `<option value="${k}" ${sk === k ? 'selected' : ''}>${v}</option>`).join('')}</select><select id="pv-n"><option value="all">Toutes les nations</option>${nats.map(n => `<option ${nat === n ? 'selected' : ''}>${e(n)}</option>`).join('')}</select><span class="muted">${fmt(rows.length)} joueur${rows.length > 1 ? 's' : ''}${list.length > known.length ? ' · ' + fmt(list.length - known.length) + ' sans info (pseudo changé ou en attente)' : ''}</span></div>
    <div class="scroll" style="max-height:520px"><table class="tbl"><thead><tr><th>Joueur</th><th>Nation</th><th>Ville</th><th>Inscrit depuis</th><th>Dernière connexion</th><th class="num">Achète au shop</th><th class="num">Vend au shop</th></tr></thead><tbody>${rows.slice(0, lim).map(p => `<tr><td><span class="name" data-player="${e(p.name)}">${e(p.name)}</span>${nat === 'Introuvables' ? ` <button class="btn sm" data-act="alias" data-n="${e(p.name)}">Il a changé de pseudo</button>` : ''}</td><td>${e(p.x.na || '—')}</td><td>${e(p.x.v || '—')}</td><td>${ancien(p.x.r)}<span class="sub">${p.x.r ? dShort(p.x.r) : ''}</span></td><td>${ilya(p.x.l)}</td><td class="num">${gold(p.v)}</td><td class="num">${gold(p.a)}</td></tr>`).join('')}</tbody></table></div>${nat === 'Introuvables' ? '<p class="hint mt">Clique sur « Il a changé de pseudo » et tape son pseudo actuel : toutes ses transactions seront regroupées sous le nouveau pseudo (stats, profil, events).</p>' : ''}${manualAliases()}${rows.length > lim ? `<div class="row" style="margin-top:10px"><button class="btn sm" data-act="pv-more">Voir 40 de plus</button></div>` : ''}`;
  }
  function refreshProv() { const el = $('#prov'); if (!el || cur !== 'stats') return; const a = document.activeElement, keep = a && a.id; el.innerHTML = provInner(); bindProv(); if (keep && $('#' + keep)) $('#' + keep).focus(); }
  function bindProv() { const s = $('#pv-s'), n = $('#pv-n'); if (s) s.onchange = () => { UI.pvs = s.value; UI.pvl = 40; refreshProv(); }; if (n) n.onchange = () => { UI.pvn = n.value; UI.pvl = 40; refreshProv(); }; }

  P.stats.after = () => {
    if (!LOGS.length) return; const A = analyzeP(); if ($('#prov')) { bindProv(); plLoad().then(() => { refreshProv(); ensurePlayers(); }); }
    { const RD = new Map(), from = periodFrom(); S.refills.forEach(f => { if (f.cost && f.t >= from) { const k = C.dayKey(f.t); RD.set(k, (RD.get(k) || 0) + f.cost); } });
      const ks = Array.from(new Set(A.dayList.map(d => d.k).concat(Array.from(RD.keys())))).sort(), dd = k => A.days.get(k) || { v: 0, a: 0 }; let cum = 0;
      mk('c-day', 'line', { labels: ks.map(k => k.slice(5)), datasets: [{ label: 'Ventes', data: ks.map(k => Math.round(dd(k).v)), borderColor: G, backgroundColor: G + '33', fill: true, tension: .3, pointRadius: 0 }, { label: 'Achats', data: ks.map(k => Math.round(dd(k).a)), borderColor: O, tension: .3, pointRadius: 0 }, { label: 'Réappros', data: ks.map(k => Math.round(RD.get(k) || 0)), borderColor: '#c2432f', tension: .3, pointRadius: 0 }] }, { unit: ' g' });
      mk('c-net', 'line', { labels: ks.map(k => k.slice(5)), datasets: [{ label: 'Bénéfice cumulé', data: ks.map(k => Math.round(cum += dd(k).v - dd(k).a - (RD.get(k) || 0))), borderColor: G, backgroundColor: G + '33', fill: true, tension: .25, pointRadius: 0 }] }, { unit: ' g' }); }
    { const c = counts(), cnt = RES.filter(r => r.stock != null);
      if (cnt.length) {
        mk('s-status', 'doughnut', { labels: ['À commander', 'À surveiller', 'OK', 'À recompter', 'Pas comptés'], datasets: [{ data: [c.order, c.watch, c.ok, c.recount + c.nodate, c.todo], backgroundColor: ['#c2432f', O, G, V, '#8b95a8'], borderWidth: 0 }] });
        const rk = RES.filter(r => r.daysLeft != null).sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 12);
        mk('s-risk', 'bar', { labels: rk.map(r => r.name), datasets: [{ label: 'Jours restants', data: rk.map(r => +r.daysLeft.toFixed(1)), backgroundColor: rk.map(r => r.status === 'order' ? '#c2432f' : r.status === 'watch' ? O : G) }] }, { h: true, unit: ' j' });
        const H = stockHistory(60);
        mk('s-hist', 'line', { labels: H.keys.map(k => k.slice(5)), datasets: [{ label: 'Blocs sous le seuil', data: H.under, borderColor: '#c2432f', backgroundColor: '#c2432f33', fill: true, tension: .25, pointRadius: 2 }] }, { unit: ' %' });
        mk('s-fill', 'line', { labels: H.keys.map(k => k.slice(5)), datasets: [{ label: 'Remplissage moyen', data: H.fill, borderColor: B, backgroundColor: B + '33', fill: true, tension: .25, pointRadius: 2 }] }, { unit: ' %' });
      } }
    { const cr = catRows(A); if (cr.length) {
      const sc = cr.filter(r => r.v > 0).sort((a, b) => b.v - a.v);
      mk('t-sales', 'bar', { labels: sc.map(r => catLabel(r.id)), datasets: [{ label: 'Ventes', data: sc.map(r => Math.round(r.v)), backgroundColor: G }] }, { h: true, unit: ' g' });
      mk('t-state', 'bar', { labels: cr.map(r => catLabel(r.id)), datasets: [{ label: 'À commander', data: cr.map(r => r.order), backgroundColor: '#c2432f' }, { label: 'À surveiller', data: cr.map(r => r.watch), backgroundColor: O }, { label: 'OK', data: cr.map(r => r.ok), backgroundColor: G }, { label: 'Pas comptés', data: cr.map(r => r.n - r.counted), backgroundColor: '#8b95a8' }] }, { h: true, stack: true });
    } }
    { const rc = recOf(periodLogs()), ks = A.dayList.map(d => d.k.slice(5));
      mk('c-n', 'bar', { labels: ks, datasets: [{ label: 'Ventes', data: A.dayList.map(d => d.nv), backgroundColor: G }, { label: 'Achats aux joueurs', data: A.dayList.map(d => d.na), backgroundColor: O }] }, { stack: true, unit: ' transactions' });
      mk('c-bask', 'line', { labels: ks, datasets: [{ label: 'Panier moyen', data: A.dayList.map(d => d.nv ? Math.round(d.v / d.nv) : null), borderColor: V, backgroundColor: V + '33', fill: true, spanGaps: true, tension: .25, pointRadius: 0 }] }, { unit: ' g' });
      { const R2 = restockIn(periodFrom()), net = A.sales - A.buys - R2.cost; if (A.sales > 0) mk('c-mix', 'doughnut', { labels: ['Achats aux joueurs', 'Réappros', net >= 0 ? 'Bénéfice' : 'Déficit'], datasets: [{ data: [Math.round(A.buys), Math.round(R2.cost), Math.abs(Math.round(net))], backgroundColor: [O, B, net >= 0 ? G : '#c2432f'], borderWidth: 0 }] }, { unit: ' g' }); }
      mk('r-hist', 'bar', { labels: rc.bins.map(b => b[2]), datasets: [{ label: 'Ventes', data: rc.hist, backgroundColor: B }] }, { unit: ' ventes' });
      mk('j-flow', 'bar', { labels: rc.flow.map(x => blabel(x.k)), datasets: [{ label: 'Nouveaux', data: rc.flow.map(x => x.nw.size), backgroundColor: V }, { label: 'Déjà connus', data: rc.flow.map(x => x.act.size - x.nw.size), backgroundColor: G }] }, { stack: true, unit: ' joueurs' });
      mk('j-loy', 'doughnut', { labels: ['1 achat', '2 à 5 achats', '6 à 20 achats', 'plus de 20'], datasets: [{ data: rc.loy, backgroundColor: ['#8b95a8', B, G, O], borderWidth: 0 }] }, { unit: ' joueurs' });
      const mg = margeOf(A).slice(0, 10); mk('b-marge', 'bar', { labels: mg.map(r => r.name), datasets: [{ label: 'Marge totale', data: mg.map(r => Math.round(r.tot)), backgroundColor: G }] }, { h: true, unit: ' g' });
      mk('a-hg', 'bar', { labels: A.hours.map((_, i) => i + 'h'), datasets: [{ label: 'Ventes', data: A.hours.map(h => Math.round(h.v)), backgroundColor: G }, { label: 'Achats', data: A.hours.map(h => Math.round(h.a)), backgroundColor: O }] }, { stack: true, unit: ' g' });
      mk('a-wg', 'bar', { labels: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], datasets: [{ label: 'Ventes', data: A.wd.map(h => Math.round(h.v)), backgroundColor: G }, { label: 'Achats', data: A.wd.map(h => Math.round(h.a)), backgroundColor: O }] }, { stack: true, unit: ' g' }); }
    const W = C.bucketDays(A.dayList, UI.bucket);
    mk('c-week', 'bar', { labels: W.map(w => w.label), datasets: [{ label: 'Ventes', data: W.map(w => Math.round(w.v)), backgroundColor: G }, { label: 'Achats', data: W.map(w => Math.round(w.a)), backgroundColor: O }] }, { unit: ' g' });
    mk('c-hour', 'bar', { labels: A.hours.map((_, i) => i + 'h'), datasets: [{ label: 'Transactions', data: A.hours.map(h => h.n), backgroundColor: B }] });
    mk('c-wd', 'bar', { labels: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], datasets: [{ label: 'Transactions', data: A.wd.map(h => h.n), backgroundColor: V }] });
    const tb = Array.from(A.blocks.values()).sort((a, b) => b.v - a.v).slice(0, 12), tc = Array.from(A.players.values()).sort((a, b) => b.v - a.v).slice(0, 12);
    mk('c-top', 'bar', { labels: tb.map(b => b.name), datasets: [{ label: 'Ventes', data: tb.map(b => Math.round(b.v)), backgroundColor: G }] }, { h: true, unit: ' g' });
    mk('c-cli', 'bar', { labels: tc.map(b => b.name), datasets: [{ label: 'Dépensé', data: tc.map(b => Math.round(b.v)), backgroundColor: B }] }, { h: true, unit: ' g' });
  };

  /* --- Profil (joueur ou bloc) --- */
  const kpi = (cl, t, v, sub) => `<div class="card kpi ${cl}"><small>${t}</small><b>${v}</b><span>${sub || '&nbsp;'}</span></div>`;
  const cc = (id, title, hint, cls) => `<div class="card"><h2>${title}</h2><p class="hint">${hint || '&nbsp;'}</p><div class="chart ${cls || ''}"><canvas id="${id}"></canvas></div></div>`;
  const players = () => ALL ? Array.from(ALL.players.values()) : [];
  const rankOf = (list, key, name) => list.slice().sort((a, b) => b[key] - a[key]).findIndex(x => x.name === name) + 1;
  const PAL = [G, B, O, V, '#c2432f', '#1d6b58', '#8b95a8'];
  let PF = null;
  function goProfile(kind, name) { if (dlg.open) closeModal(); UI.pf = { kind, name }; UI.pfk = kind; if (location.hash === '#/profil') render(); else location.hash = '#/profil'; }
  function bucketLogs(ls, mode) {
    const m = new Map();
    for (const l of ls) {
      let key, label; if (mode === 'month') { const d = new Date(l.t); key = d.getFullYear() + '-' + pad(d.getMonth() + 1); label = key; } else { const w = C.weekStart(l.t); key = C.dayKey(w.getTime()); label = pad(w.getDate()) + '/' + pad(w.getMonth() + 1); }
      let B2 = m.get(key); if (!B2) m.set(key, B2 = { key, label, qa: 0, qv: 0, a: 0, v: 0 });
      if (l.ty === 'V') { B2.qv += l.q; B2.v += l.g; } else { B2.qa += l.q; B2.a += l.g; }
    }
    return Array.from(m.values()).sort((a, b) => a.key < b.key ? -1 : 1);
  }
  const txTable = (rows, who) => `<div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>${who ? 'Joueur' : 'Bloc'}</th><th class="num">Quantité</th><th class="num">Total</th><th>Shop</th></tr></thead><tbody>${rows.map(l => `<tr><td>${dFmt(l.t)}</td><td><span class="tag ${l.ty === 'V' ? 'ok' : 'watch'}">${l.ty === 'V' ? 'Vente' : 'Achat'}</span></td><td><span class="name" ${who ? `data-player="${e(l.p)}"` : `data-block="${e(l.b)}"`}>${who ? e(l.p) : bn(l.b)}</span></td><td class="num">${fmt(l.q)}</td><td class="num">${nf2.format(l.g)} g</td><td>${shopTag(l)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">—</td></tr>'}</tbody></table></div>`;
  const bucketPills = () => `<div class="pills"><button class="pill ${UI.bucket === 'week' ? 'on' : ''}" data-act="bucket" data-b="week">Par semaine</button><button class="pill ${UI.bucket === 'month' ? 'on' : ''}" data-act="bucket" data-b="month">Par mois</button></div>`;
  const maxIdx = arr => arr.reduce((bi, x, i) => x > arr[bi] ? i : bi, 0);
  const WD = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

  function playerExtra(A, ls, all, name) {
    let mx = null; for (const l of ls) if (l.ty === 'V' && (!mx || l.g > mx.g)) mx = l;
    const st = streaks(A.dayList), rk = rankOf(all, 'v', name), gap = A.dayList.length > 1 ? (A.dayList[A.dayList.length - 1].t - A.dayList[0].t) / DAY / (A.dayList.length - 1) : 0;
    const topA = Array.from(A.blocks.values()).sort((x, y) => y.v - x.v)[0];
    return `<div class="grid g5 mt">${kpi('gold', 'Plus grosse commande', mx ? gold(mx.g) : '—', mx ? bn(mx.b) + ' · ' + dShort(mx.t) : 'aucun achat')}${kpi('green', 'Plus longue série', st.best + ' j', 'jours d\'affilée' + (st.cur > 1 ? ' · en cours : ' + st.cur + ' j' : ''))}${kpi('violet', 'Il revient', gap ? 'tous les ' + nf1.format(gap) + ' j' : '—', 'en moyenne, entre deux jours actifs')}${kpi('orange', 'Part des ventes du shop', ALL.sales ? nf1.format(A.sales / ALL.sales * 100) + ' %' : '—', 'du chiffre d\'affaires total')}${kpi('', 'Classement', all.length && A.nSales ? 'Top ' + Math.max(1, Math.ceil(rk / all.length * 100)) + ' %' : '—', topA && topA.v > 0 ? 'bloc n°1 : ' + bn(topA.name) : '')}</div>`;
  }
  function playerView(name) {
    const ls = LOGS.filter(l => l.p === name);
    if (!ls.length) return `<div class="card empty">Aucun joueur nommé « ${e(name)} ».</div>`;
    const A = C.analyze(ls), all = players(), spanD = Math.max(1, Math.round((A.last - A.first) / DAY) + 1), idle = (LAST - A.last) / DAY;
    const tagS = idle > 30 ? `<span class="tag todo">Inactif depuis ${Math.round(idle)} j</span>` : (LAST - A.first) < 30 * DAY ? '<span class="tag auto">Nouveau</span>' : '<span class="tag ok">Actif</span>';
    const shopAvg = ALL.nSales ? ALL.sales / ALL.nSales : 0, basket = A.nSales ? A.sales / A.nSales : 0;
    const bestDay = A.dayList.reduce((b, d) => !b || d.n > b.n ? d : b, null), bh = maxIdx(A.hours.map(h => h.n)), bw = maxIdx(A.wd.map(h => h.n));
    PF = { kind: 'joueur', name, A, ls };
    return `<div class="card"><div class="row"><h2 class="sp" style="font-size:24px;margin:0">🧑 ${e(name)}</h2>${tagS}</div><p class="muted">Premier achat le ${dShort(A.first)} · dernière activité le ${dShort(A.last)} (il y a ${ago(A.last)})</p>${plCard(name)}</div>
    <div class="grid g5 mt">${kpi('green', 'A dépensé', gold(A.sales), `${fmt(A.nSales)} achats · n°${rankOf(all, 'v', name)} sur ${fmt(all.length)}`)}${kpi('', 'T\'a vendu', gold(A.buys), `${fmt(A.nBuys)} ventes au shop · n°${rankOf(all, 'a', name)}`)}${kpi('gold', 'Transactions', fmt(A.n), `sur ${spanD} jours`)}${kpi('violet', 'Panier moyen', gold(basket), `moyenne du shop : ${gold(shopAvg)}`)}${kpi('grey', 'Blocs différents', fmt(A.blocks.size), 'achetés ou vendus')}
    ${kpi('orange', 'Jours actifs', fmt(A.dayList.length), `${Math.round(A.dayList.length / spanD * 100)} % des jours`)}${kpi('', 'Heure favorite', bh + ' h', `${fmt(A.hours[bh].n)} transactions`)}${kpi('', 'Jour favori', WD[bw], `${fmt(A.wd[bw].n)} transactions`)}${kpi('green', 'Record en un jour', bestDay ? fmt(bestDay.n) + ' trans.' : '—', bestDay ? dShort(bestDay.t) : '')}${kpi('grey', 'Solde pour le shop', gold(A.sales - A.buys), 'ventes − achats')}</div>
    ${playerExtra(A, ls, all, name)}
    <div class="row mt"><span class="sp"></span>${bucketPills()}</div>
    <div class="grid g2 mt">${cc('p-week', '📅 Ses dépenses dans le temps', 'Or dépensé (vert) et or reçu du shop (orange)')}${cc('p-cum', '📈 Total dépensé depuis le début', 'Cumul en or')}${cc('p-hour', '🕒 À quelle heure ?', 'Transactions par heure')}${cc('p-wd', '📆 Quel jour ?', 'Transactions par jour de la semaine')}${cc('p-top', '🏆 Ses blocs favoris', 'Or dépensé par bloc', 'tall')}${cc('p-share', '🥧 Répartition de ses dépenses', 'Les 6 blocs principaux', 'tall')}${cc('p-bask', '🛍️ Son panier moyen', 'Or dépensé par achat, par période', 'tall')}${cc('p-cat', '🗂️ Ses types préférés', 'Or dépensé par type de bloc', 'tall')}</div>
    <div class="card mt"><h2>🔥 Ses heures d'affluence</h2><p class="hint">Plus c'est foncé, plus il vient à ce moment.</p>${heat(A)}</div>
    <div class="grid g2 mt"><div class="card"><h2>📦 Détail par bloc</h2><div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>Bloc</th><th class="num">Acheté</th><th class="num">Dépensé</th><th class="num">Vendu au shop</th><th class="num">Reçu</th></tr></thead><tbody>${Array.from(A.blocks.values()).sort((a, b) => (b.v + b.a) - (a.v + a.a)).map(b => `<tr><td><span class="name" data-block="${e(b.name)}">${bn(b.name)}</span></td><td class="num">${fmt(b.qv)}</td><td class="num">${gold(b.v)}</td><td class="num">${fmt(b.qa)}</td><td class="num">${gold(b.a)}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h2>🧾 Ses dernières transactions</h2>${txTable(ls.slice(-30).reverse(), false)}</div></div>`;
  }

  function blockExtra(name, ls, A, r) {
    let mx = null, nV = 0, qV = 0; for (const l of ls) if (l.ty === 'V') { nV++; qV += l.q; if (!mx || l.g > mx.g) mx = l; }
    const bl = Array.from(ALL.blocks.values()).sort((x, y) => y.v - x.v), rk = bl.findIndex(b => b.name === name) + 1, bd = A.dayList.reduce((b, d) => !b || d.v > b.v ? d : b, null), st = streaks(A.dayList);
    return `<div class="grid g5 mt">${kpi('gold', 'Part du chiffre d\'affaires', ALL.sales ? nf1.format(A.sales / ALL.sales * 100) + ' %' : '—', rk ? 'n°' + rk + ' sur ' + fmt(bl.length) + ' blocs' : '')}${kpi('green', 'Meilleur jour', bd ? gold(bd.v) : '—', bd ? dShort(bd.t) : '')}${kpi('violet', 'Plus grosse vente', mx ? gold(mx.g) : '—', mx ? e(mx.p) + ' · ' + fmt(mx.q) + ' unités' : '')}${kpi('orange', 'Vente moyenne', nV ? fmt(Math.round(qV / nV)) + ' unités' : '—', nV && r.stack ? nf1.format(qV / nV / r.stack) + ' stacks par vente' : '')}${kpi('', 'Jours de vente', fmt(A.dayList.length), 'dont ' + st.best + ' d\'affilée au mieux')}</div>`;
  }
  function blockView(name) {
    const r = resOf(name), ls = BYB.get(name) || [];
    if (!r) return `<div class="card empty">Aucun bloc nommé « ${e(name)} ».</div>`;
    const A = C.analyze(ls), blocks = ALL ? Array.from(ALL.blocks.values()) : [], b = S.blocks[name] || {};
    let sq = 0, sg = 0, bq = 0, bg = 0, lastV = null; const cl = new Map(), sel = new Map();
    for (const l of ls) { if (l.ty === 'V') { sq += l.q; sg += l.g; lastV = l; cl.set(l.p, (cl.get(l.p) || 0) + l.g); } else { bq += l.q; bg += l.g; sel.set(l.p, (sel.get(l.p) || 0) + l.g); } }
    const pS = sq ? sg / sq : 0, pB = bq ? bg / bq : 0, ords = S.orders.filter(o => o.bloc === name).sort((a, b) => b.t - a.t), refs = S.refills.filter(x => x.bloc === name).sort((a, b) => b.t - a.t);
    PF = { kind: 'bloc', name, A, ls, cl, sel };
    return `<div class="card"><div class="row"><h2 class="sp" style="font-size:24px;margin:0">📦 ${bn(name)}</h2>${tag(r.status)}<span class="tag auto" style="font-size:13px;padding:3px 10px">${catLabel(r.cat)}</span><button class="btn" data-act="edit-block" data-n="${e(name)}">✏️ Compter / modifier</button></div>
    <p class="muted">Stack de ${r.stack}${b.lot ? ' · lot de vente : ' + b.lot : ''} · seuil ${thrTxt(r)}${r.thrAuto ? ' (auto)' : ''} · capacité ${fmt(r.maxUnits)} unités${ls.length ? ' · première transaction le ' + dShort(A.first) : ''}</p></div>
    <div class="grid g5 mt">${kpi(r.status === 'order' ? 'red' : r.status === 'watch' ? 'orange' : 'green', 'Stock actuel', r.stock == null ? '—' : fmt(r.stock), r.stock == null ? 'pas encore compté' : nf1.format(r.stacks) + ' stacks · ' + Math.round(r.fill * 100) + ' % plein')}${kpi('orange', 'Jours restants', r.daysLeft == null ? '—' : r.daysLeft > 99 ? '99+' : nf1.format(r.daysLeft), `≈ ${nf1.format(r.perDay)} vendus / jour`)}${kpi('violet', 'En commande', fmt(r.pending), r.pending ? nf1.format(r.pending / r.stack) + ' stacks en attente' : 'rien en attente')}${kpi('green', 'Chiffre d\'affaires', gold(sg), `${fmt(sq)} unités vendues` + (blocks.length ? ` · n°${rankOf(blocks, 'v', name)} sur ${blocks.length}` : ''))}${kpi('', 'Dépensé en achats', gold(bg), `${fmt(bq)} unités rachetées aux joueurs`)}
    ${kpi('gold', 'Prix de vente actuel', lastV ? nf2.format(lastV.pu) + ' g' : '—', pS ? `moyenne : ${nf2.format(pS)} g / unité` : '')}${kpi('', 'Prix d\'achat moyen', pB ? nf2.format(pB) + ' g' : '—', pS && pB ? `marge : ${nf2.format(pS - pB)} g / unité` : 'pas de rachat')}${kpi('grey', 'Ventes sur 30 jours', fmt(r.sales30), 'unités')}${kpi('violet', 'Clients différents', fmt(cl.size), 'ont acheté ce bloc')}${kpi((sg - bg - sumCost(refs)) >= 0 ? 'gold' : 'red', 'Bénéfice du bloc', gold(sg - bg - sumCost(refs)), `ventes − achats − réappros (${gold(sumCost(refs))})`)}</div>
    ${ls.length ? blockExtra(name, ls, A, r) : ''}
    ${ls.length ? `<div class="row mt"><span class="sp"></span>${bucketPills()}</div>
    <div class="grid g2 mt">${r.hasCount && r.countT && !r.live ? cc('p-stock', '📉 Stock dans le temps', 'Depuis le dernier comptage, avec le seuil en pointillés') : ''}${cc('p-week', '📅 Quantités vendues et rachetées', 'Unités par période (vert = vendu, orange = racheté)')}${cc('p-rev', '💰 Chiffre d\'affaires', 'Or encaissé par période')}${cc('p-size', '🧺 Taille des ventes', 'Combien de stacks achète-t-on d\'un coup ?')}${cc('p-price', '🏷️ Évolution du prix', 'Prix moyen par unité, jour par jour')}${cc('p-hour', '🕒 À quelle heure on l\'achète ?', 'Transactions par heure')}${cc('p-wd', '📆 Quel jour ?', 'Transactions par jour de la semaine')}${cc('p-cli', '🧑 Meilleurs clients', 'Or dépensé sur ce bloc', 'tall')}</div>
    ${sel.size ? `<div class="grid g2 mt">${cc('p-sel', '📥 Qui rapporte ce bloc au shop ?', 'Or payé aux joueurs qui te le vendent', 'tall')}<div class="card"><h2>🕑 Les 5 plus gros acheteurs</h2>${Array.from(cl.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v]) => `<div class="urgent"><div class="sp"><span class="name" data-player="${e(n)}">${bn(n)}</span></div><b>${gold(v)}</b></div>`).join('')}</div></div>` : ''}
    <div class="card mt"><h2>🔥 Heures d'affluence</h2><p class="hint">Quand ce bloc se vend le plus.</p>${heat(A)}</div>` : '<div class="callout mt">Ce bloc n\'a encore aucune transaction.</div>'}
    <div class="card mt"><h2>${catLabel(r.cat)} — autres blocs de ce type</h2><div class="pills mt">${RES.filter(x => x.cat === r.cat && x.name !== name).map(x => `<button class="pill" data-block="${e(x.name)}">${bn(x.name)}</button>`).join('') || '—'}</div></div>
    <div class="grid g2 mt"><div class="card"><h2>🚚 Commandes et réapprovisionnements</h2>${ords.length || refs.length ? `<table class="tbl"><tbody>${ords.map(o => `<tr><td>${dFmt(o.rt || o.t)}</td><td>${o.rt ? '<span class="tag ok">Commande reçue</span>' : '<span class="tag recount">Commande en attente</span>'}</td><td class="num">${fmt(o.q)}</td><td>${e(o.fo)}</td></tr>`).join('')}${refs.filter(x => !x.orderId).map(x => `<tr><td>${dFmt(x.t)}</td><td><span class="tag auto">Réappro</span></td><td class="num">${fmt(x.q)}</td><td>${e(x.note)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Rien pour ce bloc.</div>'}</div>
    <div class="card"><h2>🧾 Dernières transactions</h2>${txTable(ls.slice(-30).reverse(), true)}</div></div>`;
  }

  P.profil = () => {
    if (!LOGS.length) return hero();
    const pf = UI.pf, k = UI.pfk || 'joueur', plist = players(), blist = Array.from(ALL.blocks.values());
    const bar = `<div class="card"><div class="row"><div class="pills"><button class="pill ${k === 'joueur' ? 'on' : ''}" data-act="pf-kind" data-k="joueur">🧑 Joueur</button><button class="pill ${k === 'bloc' ? 'on' : ''}" data-act="pf-kind" data-k="bloc">📦 Bloc</button></div><input class="search sp" id="pf-q" list="dl-pf" autocomplete="off" placeholder="${k === 'bloc' ? 'Nom d\'un bloc…' : 'Pseudo d\'un joueur…'} (puis Entrée)"><datalist id="dl-pf">${(k === 'bloc' ? RES.map(r => r.name) : plist.map(p => p.name)).map(n => `<option value="${e(n)}" label="${e(frn(n))}">`).join('')}</datalist></div></div>`;
    if (!pf) {
      PF = null;
      const tp = plist.slice().sort((a, b) => b.v - a.v).slice(0, 14), tb = blist.slice().sort((a, b) => b.v - a.v).slice(0, 14);
      return bar + `<div class="grid g2 mt"><div class="card"><h2>🧑 Meilleurs clients</h2><p class="hint">Clique sur un nom pour ouvrir son profil.</p><div class="pills">${tp.map(p => `<button class="pill" data-player="${e(p.name)}">${e(p.name)}</button>`).join('')}</div></div><div class="card"><h2>📦 Blocs les plus rentables</h2><p class="hint">Clique sur un bloc pour ouvrir son profil.</p><div class="pills">${tb.map(b => `<button class="pill" data-block="${e(b.name)}">${bn(b.name)}</button>`).join('')}</div></div></div>`;
    }
    return bar + '<div class="mt"></div>' + (pf.kind === 'bloc' ? blockView(pf.name) : playerView(pf.name));
  };
  P.profil.after = () => {
    if (PF && PF.kind === 'joueur') plOne(PF.name);
    if (!LOGS.length) return;
    $('#pf-q').onchange = ev => { const v = ev.target.value.trim().toLowerCase(); if (!v) return; const k = UI.pfk || 'joueur', pool = k === 'bloc' ? RES.map(r => r.name) : players().map(p => p.name); const hit = pool.find(n => n.toLowerCase() === v) || pool.find(n => nm(n).includes(nz(v))); if (hit) goProfile(k, hit); else toast('❌ Rien trouvé pour « ' + ev.target.value + ' »'); };
    if (!PF) return; const { A, ls } = PF;
    mk('p-hour', 'bar', { labels: A.hours.map((_, i) => i + 'h'), datasets: [{ label: 'Transactions', data: A.hours.map(h => h.n), backgroundColor: B }] });
    mk('p-wd', 'bar', { labels: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], datasets: [{ label: 'Transactions', data: A.wd.map(h => h.n), backgroundColor: V }] });
    if (PF.kind === 'joueur') {
      const W = C.bucketDays(A.dayList, UI.bucket); let cum = 0;
      mk('p-week', 'bar', { labels: W.map(w => w.label), datasets: [{ label: 'Dépensé', data: W.map(w => Math.round(w.v)), backgroundColor: G }, { label: 'Reçu du shop', data: W.map(w => Math.round(w.a)), backgroundColor: O }] }, { unit: ' g' });
      mk('p-cum', 'line', { labels: A.dayList.map(d => d.k.slice(2)), datasets: [{ label: 'Total dépensé', data: A.dayList.map(d => Math.round(cum += d.v)), borderColor: G, backgroundColor: G + '33', fill: true, tension: .25, pointRadius: 0 }] }, { unit: ' g' });
      const tb = Array.from(A.blocks.values()).sort((a, b) => b.v - a.v).filter(b => b.v > 0).slice(0, 10);
      mk('p-top', 'bar', { labels: tb.map(b => b.name), datasets: [{ label: 'Dépensé', data: tb.map(b => Math.round(b.v)), backgroundColor: G }] }, { h: true, unit: ' g' });
      const all = Array.from(A.blocks.values()).filter(b => b.v > 0).sort((a, b) => b.v - a.v), top = all.slice(0, 6), rest = all.slice(6).reduce((s, b) => s + b.v, 0);
      { const cm = new Map(); A.blocks.forEach(b => { if (b.v > 0) { const id = (S.blocks[b.name] || {}).cat || C.catOf(b.name); cm.set(id, (cm.get(id) || 0) + b.v); } });
        const ce = Array.from(cm.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10); mk('p-cat', 'bar', { labels: ce.map(x => catLabel(x[0])), datasets: [{ label: 'Dépensé', data: ce.map(x => Math.round(x[1])), backgroundColor: B }] }, { h: true, unit: ' g' }); }
      { const m = new Map(); for (const l of ls) if (l.ty === 'V') { const k = bkey(l.t); const x = m.get(k) || m.set(k, { g: 0, n: 0 }).get(k); x.g += l.g; x.n++; } const ks = Array.from(m.keys()).sort();
        mk('p-bask', 'line', { labels: ks.map(blabel), datasets: [{ label: 'Panier moyen', data: ks.map(k => Math.round(m.get(k).g / m.get(k).n)), borderColor: V, backgroundColor: V + '33', fill: true, tension: .25, pointRadius: 2 }] }, { unit: ' g' }); }
      mk('p-share', 'doughnut', { labels: top.map(b => b.name).concat(rest ? ['Autres'] : []), datasets: [{ data: top.map(b => Math.round(b.v)).concat(rest ? [Math.round(rest)] : []), backgroundColor: PAL, borderWidth: 0 }] }, { unit: ' g' });
    } else {
      { const r = resOf(PF.name), sr = r && stockSeries(r, 90); if (sr) mk('p-stock', 'line', { labels: sr.keys.map(k => k.slice(5)), datasets: [{ label: 'Stock', data: sr.vals, borderColor: B, backgroundColor: B + '33', fill: true, tension: .2, pointRadius: 1 }, { label: 'Seuil', data: sr.keys.map(() => r.thrUnits), borderColor: '#c2432f', borderDash: [6, 4], pointRadius: 0, fill: false }] }, { unit: ' unités' }); }
      const W = bucketLogs(ls, UI.bucket), d = new Map();
      for (const l of ls) { const k = C.dayKey(l.t); let x = d.get(k); if (!x) d.set(k, x = { sg: 0, sq: 0, bg: 0, bq: 0 }); if (l.ty === 'V') { x.sg += l.g; x.sq += l.q; } else { x.bg += l.g; x.bq += l.q; } }
      const days = Array.from(d.keys()).sort();
      mk('p-week', 'bar', { labels: W.map(w => w.label), datasets: [{ label: 'Vendu', data: W.map(w => w.qv), backgroundColor: G }, { label: 'Racheté', data: W.map(w => w.qa), backgroundColor: O }] }, { unit: ' unités' });
      { const sk = (resOf(PF.name) || {}).stack || 64, bins = [['moins d\'un demi-stack', .5], ['jusqu\'à 1 stack', 1], ['jusqu\'à 2 stacks', 2], ['jusqu\'à 5 stacks', 5], ['jusqu\'à 1 dub', 54], ['plus d\'un dub', Infinity]], h = bins.map(() => 0);
        for (const l of ls) if (l.ty === 'V') { const s = l.q / sk; h[bins.findIndex(b => s <= b[1])]++; }
        mk('p-size', 'bar', { labels: bins.map(b => b[0]), datasets: [{ label: 'Ventes', data: h, backgroundColor: B }] }, { unit: ' ventes' }); }
      mk('p-rev', 'line', { labels: W.map(w => w.label), datasets: [{ label: 'Chiffre d\'affaires', data: W.map(w => Math.round(w.v)), borderColor: G, backgroundColor: G + '33', fill: true, tension: .25, pointRadius: 0 }] }, { unit: ' g' });
      mk('p-price', 'line', { labels: days.map(k => k.slice(2)), datasets: [{ label: 'Prix de vente', data: days.map(k => d.get(k).sq ? +(d.get(k).sg / d.get(k).sq).toFixed(3) : null), borderColor: G, spanGaps: true, tension: .2, pointRadius: 0 }, { label: 'Prix d\'achat', data: days.map(k => d.get(k).bq ? +(d.get(k).bg / d.get(k).bq).toFixed(3) : null), borderColor: O, spanGaps: true, tension: .2, pointRadius: 0 }] }, { unit: ' g' });
      const tc = Array.from(PF.cl.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10), ts = Array.from(PF.sel.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
      mk('p-cli', 'bar', { labels: tc.map(x => x[0]), datasets: [{ label: 'Dépensé', data: tc.map(x => Math.round(x[1])), backgroundColor: B }] }, { h: true, unit: ' g' });
      mk('p-sel', 'bar', { labels: ts.map(x => x[0]), datasets: [{ label: 'Reçu', data: ts.map(x => Math.round(x[1])), backgroundColor: O }] }, { h: true, unit: ' g' });
    }
  };

  /* --- Recherche --- */
  const PS = 50;
  P.recherche = () => !LOGS.length ? hero() : `<div class="card"><div class="row"><input class="search" id="sq" placeholder="🔎 Joueur ou bloc…" value="${e(UI.sq)}"><select id="st"><option value="all">Ventes et achats</option><option value="V">Ventes seulement</option><option value="A">Achats seulement</option></select><select id="so"><option value="all">Tous les shops</option>${owners().map(o => `<option value="${e(o)}">${e(o)}</option>`).join('')}</select><label>du <input type="date" id="sf" value="${UI.from}"></label><label>au <input type="date" id="sto" value="${UI.to}"></label></div><div id="sres" class="mt"></div></div>`;
  function searchRows() {
    const q = nz(UI.sq), f = UI.from ? new Date(UI.from + 'T00:00:00').getTime() : 0, t = UI.to ? new Date(UI.to + 'T00:00:00').getTime() + DAY : Infinity;
    const L = []; for (let i = LOGS.length - 1; i >= 0; i--) { const l = LOGS[i]; if (l.t < f) break; if (l.t >= t) continue; if (UI.st !== 'all' && l.ty !== UI.st) continue; if (UI.so !== 'all' && ownerOf(l) !== UI.so) continue; if (q && !nm(l.b).includes(q) && !nz(l.p).includes(q) && !(l.s && l.s.includes(UI.sq.trim()))) continue; L.push(l); }
    const pages = Math.max(1, Math.ceil(L.length / PS)); UI.page = Math.min(UI.page, pages - 1);
    const sum = L.reduce((s, l) => s + l.g, 0);
    $('#sres').innerHTML = `<div class="row"><b>${fmt(L.length)} résultat(s)</b><span class="muted">· total ${gold(sum)}</span><span class="sp"></span><button class="btn sm" data-act="pg" data-d="-1" ${UI.page ? '' : 'disabled'}>◀</button><span>Page ${UI.page + 1} / ${pages}</span><button class="btn sm" data-act="pg" data-d="1" ${UI.page < pages - 1 ? '' : 'disabled'}>▶</button></div>
    <div class="scroll mt"><table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Bloc</th><th class="num">Quantité</th><th>Joueur</th><th class="num">Prix unité</th><th class="num">Total</th><th>Shop</th></tr></thead><tbody>${L.slice(UI.page * PS, UI.page * PS + PS).map(l => `<tr><td>${dFmt(l.t)}</td><td><span class="tag ${l.ty === 'V' ? 'ok' : 'watch'}">${l.ty === 'V' ? 'Vente' : 'Achat'}</span></td><td><span class="name" data-block="${e(l.b)}">${bn(l.b)}</span></td><td class="num">${fmt(l.q)}</td><td><span class="name" data-player="${e(l.p)}">${e(l.p)}</span></td><td class="num">${nf2.format(l.pu)}</td><td class="num">${nf2.format(l.g)}</td><td>${shopTag(l)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">Aucun résultat.</td></tr>'}</tbody></table></div>`;
  }
  P.recherche.after = () => { if (!LOGS.length) return; $('#st').value = UI.st; $('#so').value = UI.so; searchRows(); $('#so').onchange = ev => { UI.so = ev.target.value; UI.page = 0; searchRows(); };
    $('#sq').oninput = ev => { UI.sq = ev.target.value; UI.page = 0; searchRows(); }; $('#st').onchange = ev => { UI.st = ev.target.value; UI.page = 0; searchRows(); };
    $('#sf').onchange = ev => { UI.from = ev.target.value; UI.page = 0; searchRows(); }; $('#sto').onchange = ev => { UI.to = ev.target.value; UI.page = 0; searchRows(); }; };

  /* --- Réglages --- */

  /* ---------- Event : concours acheteurs / vendeurs sur une période ---------- */
  const PARIS = { timeZone: 'Europe/Paris' };
  const dP = t => new Date(t).toLocaleString('fr-FR', Object.assign({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }, PARIS));
  const dPd = t => new Date(t).toLocaleDateString('fr-FR', Object.assign({ day: 'numeric', month: 'long', year: 'numeric' }, PARIS));
  const inP = t => { const p = {}; new Intl.DateTimeFormat('en-CA', Object.assign({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, PARIS)).formatToParts(new Date(t)).forEach(x => p[x.type] = x.value); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const evState = ev => { const n = Date.now(); return n < ev.start ? 'soon' : n > ev.end ? 'done' : 'live'; };
  const EV_LBL = { soon: 'À venir', live: 'En cours', done: 'Terminé' };
  const EV_METRIC = { gold: ['Or échangé', 'g'], qty: ['Quantité de blocs', 'blocs'], tx: ['Nombre de transactions', 'transactions'] };
  const evVal = (r, k) => k === 'g' ? gold(r.g) : k === 'q' ? fmt(r.q) + ' blocs' : fmt(r.n) + ' transaction' + (r.n > 1 ? 's' : '');
  const evSel = () => { const L = (S.events || []).slice().sort((a, b) => b.start - a.start); return L.find(x => x.id === UI.ev) || L.find(x => evState(x) === 'live') || L.find(x => evState(x) === 'soon') || L[0] || null; };
  const evRank = ev => { const k = ev.id + '|' + LK + '|' + ev.start + ev.end + ev.metric + ev.excl.join(); if (!EVR || EVR.k !== k) EVR = { k, r: C.eventRanking(LOGS, ev) }; return EVR.r; };
  const MEDAL = ['#e0a419', '#aab3ad', '#b87333'];
  function podium(title, sub, list, key, prizes) {
    const rows = list.slice(0, 3).map((r, i) => `<div class="pod p${i + 1}"><span class="rk" style="--m:${MEDAL[i]}">${i + 1}</span><div class="sp"><button class="plink" data-player="${e(r.name)}">${e(r.name)}</button><span class="sub">${evVal(r, key)}${key !== 'g' ? ' · ' + gold(r.g) : ''}</span></div>${prizes[i] ? `<span class="prize">${e(prizes[i])}</span>` : ''}</div>`).join('');
    const rest = list.slice(3, 10);
    return `<div class="card"><h2>${title}</h2><p class="hint">${sub}</p>${rows || '<div class="empty">Personne pour le moment.</div>'}
      ${rest.length ? `<table class="tbl mt"><tbody>${rest.map((r, i) => `<tr><td class="num" style="width:36px">${i + 4}</td><td><button class="plink" data-player="${e(r.name)}">${e(r.name)}</button></td><td class="num">${evVal(r, key)}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
  }
  P.event = () => {
    const ev = evSel(), L = (S.events || []).slice().sort((a, b) => b.start - a.start);
    const bar = `<div class="row"><div class="pills">${L.map(x => `<button class="pill ${ev && ev.id === x.id ? 'on' : ''}" data-act="ev-pick" data-id="${e(x.id)}">${e(x.name)}</button>`).join('')}</div><span class="sp"></span><button class="btn primary" data-act="ev-new">Créer un event</button></div>`;
    if (!ev) return bar + `<div class="card mt"><div class="empty"><b>Aucun event pour le moment.</b><br>Crée un concours : tu choisis les dates, les lots, et le site calcule tout seul le top 3 des acheteurs et des vendeurs.</div></div>`;
    if (!LOGS.length) return bar + hero();
    const R = evRank(ev), st = evState(ev), now = Date.now(), left = st === 'soon' ? ev.start - now : ev.end - now, days = Math.floor(left / DAY), hrs = Math.floor(left % DAY / 3600000);
    const when = st === 'soon' ? `Commence dans ${days ? days + ' j ' : ''}${hrs} h` : st === 'live' ? `Se termine dans ${days ? days + ' j ' : ''}${hrs} h` : 'Terminé';
    const late = st !== 'soon' && LAST < Math.min(now, ev.end) - 6 * 3600000 ? `<div class="callout warn mt">Les données du shop s'arrêtent le <b>${dFmt(LAST)}</b> : le classement n'est peut-être pas à jour.</div>` : '';
    return bar + `<div class="card mt"><div class="row"><div class="sp"><h2 style="font-size:22px;margin:0">${e(ev.name)}</h2><p class="muted" style="margin-top:2px">Du ${dP(ev.start)} au ${dP(ev.end)} (heure de Paris)</p></div><span class="tag ${st === 'live' ? 'ok' : st === 'soon' ? 'watch' : 'todo'}">${EV_LBL[st]}</span><button class="btn sm" data-act="ev-copy">Copier pour Discord</button><button class="btn sm" data-act="ev-edit" data-id="${e(ev.id)}">Modifier</button><button class="btn sm danger" data-act="ev-del" data-id="${e(ev.id)}">Supprimer</button></div>
      <p class="hint" style="margin:10px 0 0">Classement par <b>${EV_METRIC[ev.metric][0].toLowerCase()}</b>.${ev.excl.length ? ' Exclus : ' + e(ev.excl.join(', ')) + '.' : ''} ${when}.</p></div>
    <div class="grid g4 mt"><div class="card kpi green"><small>Participants</small><b>${fmt(R.players)}</b><span>joueurs différents</span></div><div class="card kpi gold"><small>Or échangé</small><b>${gold(R.gold)}</b><span>pendant l'event</span></div><div class="card kpi violet"><small>Transactions</small><b>${fmt(R.tx)}</b><span>achats et ventes</span></div><div class="card kpi grey"><small>${st === 'live' ? 'Temps restant' : st === 'soon' ? 'Début dans' : 'Durée'}</small><b>${st === 'done' ? Math.round((ev.end - ev.start) / DAY) + ' j' : (days ? days + ' j ' : '') + hrs + ' h'}</b><span>${st === 'done' ? 'event terminé' : 'avant ' + (st === 'live' ? 'la fin' : 'le début')}</span></div></div>${late}
    <div class="grid g2 mt">${podium('Meilleurs acheteurs', 'Les joueurs qui ont le plus acheté au shop.', R.buyers, R.key, ev.prizes.b)}${podium('Meilleurs vendeurs', 'Les joueurs qui ont le plus vendu au shop.', R.sellers, R.key, ev.prizes.s)}</div>`;
  };
  function evForm(ev) {
    const nx = new Date(), y = nx.getMonth() === 11 ? nx.getFullYear() + 1 : nx.getFullYear(), m = (nx.getMonth() + 1) % 12, last = new Date(y, m + 1, 0).getDate(), p2 = n => String(n).padStart(2, '0'), MN = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const d = ev || { name: 'Event de ' + MN[m], metric: 'gold', prizes: { b: [], s: [] }, excl: [] };
    const sv = ev ? inP(ev.start) : `${y}-${p2(m + 1)}-01T00:00`, evv = ev ? inP(ev.end) : `${y}-${p2(m + 1)}-${p2(last)}T23:59`;
    const pz = (k, i) => e((d.prizes[k] || [])[i] || '');
    modal(`<h2>${ev ? 'Modifier l\'event' : 'Créer un event'}</h2>
      <label class="f">Nom</label><input class="field" id="ev-n" maxlength="60" value="${e(d.name)}">
      <div class="grid g2"><div><label class="f">Début <small>(heure de Paris)</small></label><input class="field" type="datetime-local" id="ev-s" value="${sv}"></div><div><label class="f">Fin <small>(incluse)</small></label><input class="field" type="datetime-local" id="ev-e" value="${evv}"></div></div>
      <label class="f">Le classement se fait sur</label><select class="field" id="ev-m">${Object.entries(EV_METRIC).map(([k, v]) => `<option value="${k}" ${d.metric === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
      <div class="grid g2"><div><label class="f">Lots des acheteurs <small>(facultatif)</small></label>${[0, 1, 2].map(i => `<input class="field" style="margin-bottom:6px" id="ev-b${i}" maxlength="80" placeholder="${i + 1}${i ? 'e' : 'er'} : ex. 64 diamants" value="${pz('b', i)}">`).join('')}</div>
      <div><label class="f">Lots des vendeurs <small>(facultatif)</small></label>${[0, 1, 2].map(i => `<input class="field" style="margin-bottom:6px" id="ev-s${i}" maxlength="80" placeholder="${i + 1}${i ? 'e' : 'er'} : ex. 64 diamants" value="${pz('s', i)}">`).join('')}</div></div>
      <label class="f">Joueurs exclus du classement <small>(séparés par des virgules, ex. le staff)</small></label><input class="field" id="ev-x" value="${e(d.excl.join(', '))}">
      <p class="hint mt">Acheteur = joueur qui achète au shop. Vendeur = joueur qui vend au shop.</p>
      <div class="dlg-foot"><button type="button" class="btn" data-act="close">Annuler</button><button type="button" class="btn primary" data-act="ev-save" data-id="${ev ? e(ev.id) : ''}">${ev ? 'Enregistrer' : 'Créer l\'event'}</button></div>`);
  }
  function evSave(id) {
    const n = val('ev-n').trim(), s = C.parseDate(val('ev-s').replace('T', ' ') + ':00'), en = C.parseDate(val('ev-e').replace('T', ' ') + ':00') + 59999;
    if (!n) return toast('Donne un nom à l\'event.'); if (!s || !en) return toast('Choisis une date de début et de fin.'); if (en <= s) return toast('La fin doit être après le début.');
    const pr = k => [0, 1, 2].map(i => val('ev-' + k + i).trim());
    const eid = id || newId(); emit('event', { id: eid, name: n, start: s, end: en, metric: val('ev-m'), prizes: { b: pr('b'), s: pr('s') }, excl: val('ev-x').split(',').map(x => x.trim()).filter(Boolean) });
    UI.ev = eid; commit(id ? 'Event modifié' : 'Event créé');
  }
  function evCopy() {
    const ev = evSel(); if (!ev) return; const R = evRank(ev), k = R.key, st = evState(ev), M = ['🥇', '🥈', '🥉'];
    const blk = (t, l, pz) => `**${t}**\n` + (l.slice(0, 3).map((r, i) => `${M[i]} ${r.name} : ${evVal(r, k)}${pz[i] ? ' → ' + pz[i] : ''}`).join('\n') || 'Personne pour le moment');
    copy(`🏆 **${ev.name}** (${dPd(ev.start)} au ${dPd(ev.end)})\n${st === 'done' ? 'Classement final' : st === 'soon' ? 'Commence bientôt' : 'Classement au ' + dP(Date.now())}\n\n${blk('Meilleurs acheteurs', R.buyers, ev.prizes.b)}\n\n${blk('Meilleurs vendeurs', R.sellers, ev.prizes.s)}`); toast('Classement copié, prêt à coller dans Discord');
  }

  /* Items « HeadDatabase's Head » : reconnus par leur prix unitaire (modifiable si les prix changent) */
  function headUnknown() { const m = new Map(); for (const l of LOGS) if (C.isHeadName(l.b)) { const u = l.pu > 0 ? l.pu : (l.q ? l.g / l.q : 0), k = Math.round(u * 100) / 100, r = m.get(k) || { u: k, n: 0, q: 0 }; r.n++; r.q += l.q; m.set(k, r); } return Array.from(m.values()).sort((x, y) => y.n - x.n); }
  function headsCard() {
    const H = C.headsOf(S), unk = headUnknown();
    const on = H.on;
    return `<label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="hd-on" data-act="heads-toggle" ${on ? 'checked' : ''}> <b>Séparer les items du serveur</b></label>
    ${on ? '' : '<p class="hint">Désactivé : tout reste regroupé sous « HeadDatabase\'s Head ». Les prix ci-dessous sont gardés pour quand tu réactiveras.</p>'}<p class="hint">Dans les logs, ces 3 items arrivent sous le même nom (« HeadDatabase's Head »). Le site les sépare grâce au <b>prix unitaire</b> (vente ou rachat). Si un prix change, ajoute le nouveau ici. Plusieurs prix : sépare-les par une virgule (ex : 16, 18).</p>
    ${Object.keys(C.HEAD_NAMES).map(k => `<label class="f">${C.HEAD_NAMES[k]} <small>— prix unitaires en g</small></label><input class="field" id="hd-${k}" value="${e(H[k].join(', '))}">`).join('')}
    <div class="dlg-foot" style="justify-content:flex-start"><button class="btn primary" data-act="heads-save">Enregistrer les prix</button><button class="btn" data-act="heads-reset">Valeurs d'origine</button></div>
    ${!on ? '' : unk.length ? `<hr style="border:0;border-top:1px solid var(--border);margin:14px 0"><b>⚠️ Prix non reconnus</b><p class="hint">Ces lignes restent sous « HeadDatabase's Head ». Attribue chaque prix à l'item qui convient (ou c'est peut-être un 4ᵉ item : dis-le moi).</p>
    ${unk.slice(0, 12).map(r => `<div class="urgent"><div class="sp">${r.u} g l'unité <span class="muted">· ${r.n} lignes</span></div>${Object.keys(C.HEAD_NAMES).map(k => `<button class="btn sm" data-act="heads-add" data-k="${k}" data-u="${r.u}">${C.HEAD_NAMES[k]}</button>`).join('')}</div>`).join('')}` : '<p class="hint">✅ Tous les prix sont reconnus.</p>'}`;
  }
  P.reglages = () => `<div class="grid g2"><div class="card"><h2>📥 Données (logs)</h2>
    <p class="hint">${LOGS.length ? `${fmt(LOGS.length)} transactions chargées (${S.meta.source || '?'}, le ${dFmt(S.meta.loadedAt)}). Dernière : ${dFmt(LAST)}.` : 'Aucune donnée chargée.'}</p>
    <div class="hero" id="drop" style="padding:22px"><p style="margin:0 0 10px">Dépose ton fichier <b>.csv</b> ici</p><button class="btn primary" data-act="pick">Choisir un fichier</button></div>
    <label class="f">Ou depuis un lien Google Sheets « publié sur le web » (CSV) <small>— le bouton se mettra à jour tout seul à chaque clic</small></label>
    <div class="row"><input class="field sp" id="url" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?output=csv" value="${e(S.settings.csvUrl || DEFAULT_CSV)}"><button class="btn" data-act="load-url">Actualiser</button></div>
    <p class="hint mt">Astuce : si un fichier <code>data/logs.csv</code> existe à côté du site, il est chargé automatiquement au démarrage.</p>
    <button class="btn mt" data-act="demo">🧪 Charger des données d'exemple</button></div>
    <div class="card"><h2>🎛️ Paramètres</h2>
    <label class="f">Capacité d'un shop (en stacks) <small>— 108 = double coffre + tonneau</small></label><input type="number" class="field" id="s-max" min="1" value="${S.settings.maxStacks}">
    <label class="f">Jours de stock à garder en réserve <small>— sert à calculer les seuils automatiques</small></label><input type="number" class="field" id="s-cover" min="1" value="${S.settings.coverDays}">
    <div class="dlg-foot" style="justify-content:flex-start"><button class="btn primary" data-act="save-settings">Enregistrer</button></div>
    <hr style="border:0;border-top:1px solid var(--border);margin:18px 0"><h2>➕ Ajouter un bloc</h2><p class="hint">Pour un bloc qui n'a encore jamais été vendu.</p>
    <div class="row"><input id="nb" placeholder="Nom exact (ex : Bamboo Block)" class="sp"><button class="btn" data-act="add-block">Ajouter</button></div></div>
    <div class="card"><h2>🟢 Stock en direct (API)</h2><p class="hint">Le site lit le stock réel de chaque shop qui vend un bloc (au lieu de le calculer depuis ton dernier comptage). Les blocs sans shop connu gardent le calcul par comptage.</p>
    <label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" data-act="live-toggle" ${(S.settings || {}).live === false ? '' : 'checked'}> <b>Utiliser le stock en direct</b></label>
    <div class="row"><label class="f" style="margin:0">Limiter à certains propriétaires (séparés par des virgules, vide = tous)</label><input class="field" id="live-own" style="max-width:320px" value="${e(((S.settings || {}).liveOwners || []).join(', '))}"><button class="btn sm" data-act="live-save">Enregistrer</button></div>
    <p class="hint mt">${Object.keys(LIVE).length} bloc(s) suivi(s) en direct · ${ETAT.length} shop(s) connus${ETAT.length ? ' · dernière info à ' + hhmm(Math.max(...ETAT.map(x => Number(x.maj) * 1000))) : ''}</p></div>
    <div class="card"><h2>🎁 Items du serveur (têtes)</h2>${headsCard()}</div>
    <div class="card"><h2>🗂️ Types de blocs</h2><p class="hint">Mets les types dans <b>l'ordre où ton shop est rangé</b> : la fenêtre « Faire l'inventaire » (page Stock) suivra cet ordre, pour que tu fasses le tour une seule fois. Chaque bloc est classé automatiquement ; pour changer le type d'un bloc, clique sur son nom dans l'inventaire.</p>
    ${catOrder().map((id, i, o) => `<div class="urgent"><div class="sp">${catLabel(id)} <span class="muted">· ${RES.filter(r => r.cat === id).length} blocs</span></div><button class="btn sm" data-act="cat-up" data-c="${id}" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-act="cat-down" data-c="${id}" ${i < o.length - 1 ? '' : 'disabled'}>↓</button></div>`).join('')}
    <button class="btn mt" data-act="cat-reset">Remettre l'ordre par défaut</button></div>
    <div class="card"><h2>💾 Sauvegarde</h2><p class="hint">✅ Tes comptages, seuils, commandes et réapprovisionnements sont déjà enregistrés en ligne (onglet « Partage » du Google Sheet) et partagés avec l\'équipe. Ce fichier est seulement une copie de secours facultative.</p>
    <div class="row"><button class="btn" data-act="export">⬇️ Télécharger une sauvegarde</button><button class="btn" data-act="import">⬆️ Restaurer une sauvegarde</button></div></div>
    <div class="card"><h2>🗑️ Tout effacer</h2><p class="hint">Supprime les données, les comptages et les réglages de ce navigateur. Impossible d'annuler.</p><button class="btn danger" data-act="reset">Tout effacer</button></div></div>`;

  /* ---------- Fiches (bloc / joueur) ---------- */
  function openBlock(name) {
    const r = resOf(name) || C.computeBlock(name, S.blocks[name], BYB.get(name), [], S.settings, LAST), b = S.blocks[name] || {}, ls = (BYB.get(name) || []).slice(-6).reverse();
    modal(`<h2>${e(name)}</h2><p class="muted">${tag(r.status)} &nbsp; stack de ${r.stack} · ventes 30 j : ${fmt(r.sales30)} (≈ ${nf1.format(r.perDay)} / jour)${r.daysLeft != null ? ` · il reste ~${nf1.format(r.daysLeft)} jours` : ''}</p>
    ${r.stock != null ? `<div class="callout mt">Stock estimé : <b>${fmt(r.stock)}</b> unités (${nf1.format(r.stacks)} stacks) = comptage ${fmt(b.count)} + achats ${fmt(r.buys)} + réappros ${fmt(r.ref)} − ventes ${fmt(r.sales)}</div>` : ''}
    <label class="f">Type de bloc <small>— classé automatiquement, change-le si besoin</small></label><select class="field" id="m-cat"><option value="">Automatique (${e(catInfo(C.catOf(name)).label)})</option>${C.CATS.map(c => `<option value="${c.id}" ${b.cat === c.id ? 'selected' : ''}>${c.emoji} ${c.label}</option>`).join('')}</select>
    <div class="grid g2"><div><label class="f">Quantité comptée (unités)</label><input class="field" id="m-c" type="number" min="0" value="${e(b.count)}"></div><div><label class="f">Date du comptage</label><input class="field" id="m-t" type="datetime-local" value="${b.countT ? localInput(b.countT) : localInput(Date.now())}"></div>
    <div><label class="f">Seuil <small>— vide = automatique (${C.autoThreshold(BYB.get(name) || [], r.stack, S.settings, LAST)})</small></label><div class="row" style="flex-wrap:nowrap;gap:6px"><input class="field" id="m-s" type="number" min="0" step="any" value="${b.threshold != null ? toUnit(b.threshold, r, thuOf(r)) : ''}"><select class="field" id="m-su" style="width:auto">${uOpts(thuOf(r))}</select></div></div><div><label class="f">Taille d'une stack <small>— vide = automatique (${C.autoStack(name)})</small></label><input class="field" id="m-k" type="number" min="1" value="${e(b.stack)}"></div></div>
    ${ls.length ? `<label class="f">Dernières transactions</label><table class="tbl">${ls.map(l => `<tr><td>${dFmt(l.t)}</td><td>${l.ty === 'V' ? 'Vente' : 'Achat'}</td><td class="num">${fmt(l.q)}</td><td>${e(l.p)}</td></tr>`).join('')}</table>` : ''}
    <div class="dlg-foot"><button type="button" class="btn" data-act="close">Fermer</button><button type="button" class="btn primary" data-act="save-block" data-n="${e(name)}">Enregistrer</button></div>`);
  }
  function saveBlock(name) {
    const d = { n: name }, set = (k, v) => { d[k] = v === '' ? null : Number(v); };
    set('count', val('m-c')); set('threshold', val('m-s')); { const r = resOf(name), u = val('m-su'); if (d.threshold != null && r) d.threshold = r2(fromUnit(d.threshold, r, u)); d.thu = u === 'lot' ? 'lot' : null; } set('stack', val('m-k')); if (val('m-c') !== '') d.countT = new Date(val('m-t')).getTime() || Date.now();
    for (const k of ['count', 'threshold']) if (d[k] != null && !(d[k] >= 0)) d[k] = null; if (d.stack != null && !(d.stack >= 1)) d.stack = null;
    d.cat = val('m-cat') || null; emit('block', d); commit('✅ Enregistré');
  }

  /* ---------- Données d'exemple ---------- */
  function demoCSV() {
    const names = ['Oak Log', 'Spruce Log', 'Birch Log', 'Glass', 'Stone', 'Cobblestone', 'White Concrete', 'Block of Iron', 'Block of Gold', 'Steak', 'Bread', 'Sand', 'Bamboo Block', 'Bricks', 'Stone Bricks', 'Oak Planks', 'Dirt', 'Gravel', 'Sea Lantern', 'Netherite Pickaxe', 'Diamond Sword', 'Ender Pearl', 'Hay Bale', 'Terracotta', 'Quartz Block'];
    let s = 42; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const players = Array.from({ length: 40 }, (_, i) => ['Zenix', 'Lilou', 'Kaelo', 'Mira', 'Tomo', 'Nyx', 'Ravi', 'Elio'][i % 8] + (i + 1));
    const rows = ['id,date,type,bloc,quantite,joueur,prix_unitaire,total']; let id = 1; const now = Date.now();
    for (let d = 89; d >= 0; d--) for (let k = 0, n = 60 + Math.floor(rnd() * 80); k < n; k++) {
      const wi = Math.floor(rnd() * rnd() * names.length), name = names[wi], t = new Date(now - d * DAY); const hr = Math.floor(8 + rnd() * rnd() * 16 + (rnd() < .3 ? 6 : 0)) % 24; t.setHours(hr, Math.floor(rnd() * 60), Math.floor(rnd() * 60));
      const buy = rnd() < .18, st = C.autoStack(name), q = Math.max(1, Math.round(st * (0.5 + rnd() * 3))), pu = Math.round((0.05 + (wi % 7) * 0.12) * 100) / 100;
      rows.push([id++, localInput(t.getTime()).replace('T', ' ') + ':00', buy ? 'Achat' : 'Vente', name, q, players[Math.floor(rnd() * rnd() * players.length)], pu, (q * pu).toFixed(2)].join(','));
    }
    return rows.join('\n');
  }

  /* ---------- Affichage ---------- */
  function render() {
    DEFER = false;
    killCharts(); const c = counts(), pg = P[cur] ? cur : 'accueil';
    $('#title').textContent = TITLES[pg][0]; $('#subtitle').textContent = TITLES[pg][1]; document.title = TITLES[pg][0] + ' — Banque de France';
    $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.p === pg));
    const nb = $('#nav-badge'); nb.hidden = !c.order; nb.textContent = c.order;
    updateFoot();
    const stale = pg !== 'banque' && LOGS.length && Date.now() - LAST > 2 * DAY;
    $('#banner').innerHTML = stale ? `<div class="callout warn" style="margin-bottom:18px">⏳ Les données s'arrêtent le <b>${dFmt(LAST)}</b>. Va dans <a href="#/reglages"><u>Réglages</u></a> pour les actualiser.</div>` : '';
    $('#page').innerHTML = P[pg](); if (P[pg].after) P[pg].after(); deEmoji($('#page'));
  }
  /* titres et boutons sans emoji de tête : plus sobre */
  const EMO = /^[\p{Extended_Pictographic}\uFE0F\u200d]+\s*/u;
  function deEmoji(root) { root.querySelectorAll('h2,h3,.btn:not(.ghost),.callout,.hero h2').forEach(el => { const n = el.firstChild; if (n && n.nodeType === 3 && EMO.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(EMO, ''); }); }
  function route() { cur = (location.hash.replace(/^#\/?/, '') || 'accueil'); if (cur === 'inventaire') { history.replaceState(null, '', '#/stock'); cur = 'stock'; setTimeout(openInv, 0); } if (!P[cur]) cur = 'accueil'; window.scrollTo(0, 0); render(); }
  document.addEventListener('change', ev => { const i = ev.target.closest && ev.target.closest('.cost-in'); if (!i) return; emit('cost', { id: i.dataset.id, cost: costVal(i.value) }); commit('✅ Coût enregistré'); });
  window.addEventListener('hashchange', route);

  /* ---------- Actions (clics) ---------- */
  function pickFile(cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = '.csv,.txt,.json'; i.onchange = () => { const f = i.files[0]; if (f) f.text().then(t => cb(t, f.name)); }; i.click(); }
  const ACT = {
    close: closeModal,
    icat: el => { UI.icat = el.dataset.c; $$('#icats .pill').forEach(b => b.classList.toggle('on', b.dataset.c === UI.icat)); invRows(); },
    'cat-up': el => moveCat(el.dataset.c, -1), 'cat-down': el => moveCat(el.dataset.c, 1),
    'heads-save': () => { const H = {}; for (const k of Object.keys(C.HEAD_NAMES)) H[k] = val('hd-' + k).split(/[;,\s]+/).map(s => C.num(s)).filter(v => v > 0); emit('settings', { heads: H }); commit('✅ Prix enregistrés'); },
    'live-toggle': el => { emit('settings', { live: !!el.checked }); commit(el.checked ? 'Stock en direct activé' : 'Stock en direct désactivé'); },
    'live-save': () => { emit('settings', { liveOwners: ($('#live-own').value || '').split(',') }); commit('✅ Enregistré'); },
    'heads-toggle': el => { emit('settings', { headSplit: !!el.checked }); commit(el.checked ? 'Items du serveur séparés' : 'Items du serveur regroupés'); },
    'heads-reset': () => { emit('settings', { heads: C.HEAD_DEF }); commit('Prix remis par défaut'); },
    'heads-add': el => { const H = C.headsOf(S), k = el.dataset.k, u = +el.dataset.u; H[k] = H[k].concat([u]); emit('settings', { heads: H }); commit('✅ ' + u + ' g ajouté à ' + C.HEAD_NAMES[k]); },
    'cat-reset': () => { emit('settings', { catOrder: [] }); commit('Ordre remis par défaut'); },
    'cat-go': el => { UI.cat = el.dataset.c; UI.sort = 'type'; location.hash = '#/stock'; },
    'pf-kind': el => { UI.pfk = el.dataset.k; render(); },
    'edit-block': el => openBlock(el.dataset.n),
    'add-order': () => { const r = resOf(val('ob')), k = val('ou') === 's' ? (r ? r.stack : 64) : 1; addOrder(val('ob'), Number(val('oq')) * k, val('of'), val('on')); },
    'quick-order': el => addOrder(el.dataset.n, +el.dataset.q, '', ''),
    'order-recv': el => recvOrder(el.dataset.id), 'order-undo': el => undoOrder(el.dataset.id),
    'order-del': el => { if (!confirm('Supprimer cette commande ?')) return; emit('order_del', { id: el.dataset.id }); commit(); }, pick: () => pickFile((t, n) => ingest(t, 'fichier ' + n)), demo: () => { if (LOGS.length && !confirm('Remplacer tes vraies données par des données d\'exemple ? (les vraies reviendront toutes seules à la prochaine actualisation)')) return; ingest(demoCSV(), 'demo'); },
    goto: el => { UI.filter = el.dataset.f; },
    filter: el => { UI.filter = el.dataset.f; render(); }, 'save-count': saveCount, 'inv-open': openInv,
    period: el => { UI.period = +el.dataset.d; render(); }, bucket: el => { UI.bucket = el.dataset.b; render(); },
    pg: el => { UI.page += +el.dataset.d; searchRows(); },
    'copy-order': () => { const L = RES.filter(r => (r.status === 'order' || r.status === 'watch') && r.rest > 0).sort(byCat); if (!L.length) return toast('Rien à commander pour le moment.'); copy('Hi, would like to order :\n' + L.map(r => { const d = Math.max(1, Math.round(r.rest / (C.DUB * r.stack))); return `- ${d} dub${d > 1 ? 's' : ''} of ${r.name.toLowerCase()}`; }).join('\n')); },
    'add-refill': () => { const k = val('rf-u') === 's' ? (resOf(val('rf-b')) || {}).stack || 64 : 1; addRefill(val('rf-b'), Number(val('rf-q')) * k, val('rf-n'), val('rf-c')); },
    'quick-refill': el => addRefill(el.dataset.n, +el.dataset.q, 'Rempli depuis la liste'),
    'del-refill': el => { emit('refill_del', { id: el.dataset.id }); commit(); },
    'save-block': el => saveBlock(el.dataset.n),
    alias: el => { const to = (prompt('Quel est le pseudo actuel de « ' + el.dataset.n + ' » ?') || '').trim(); if (!to) return; if (to.toLowerCase() === el.dataset.n.toLowerCase()) return toast('C\'est le même pseudo.'); emit('alias', { from: el.dataset.n, to }); commit('Pseudo associé : ' + el.dataset.n + ' → ' + to); },
    'alias-del': el => { emit('alias_del', { from: el.dataset.n }); commit('Association retirée'); }, sec: el => { UI.sec = el.dataset.s; render(); }, 'pv-more': () => { UI.pvl = (UI.pvl || 40) + 40; refreshProv(); },
    'ev-pick': el => { UI.ev = el.dataset.id; render(); }, 'ev-new': () => evForm(null), 'ev-edit': el => evForm((S.events || []).find(x => x.id === el.dataset.id)), 'ev-save': el => evSave(el.dataset.id), 'ev-copy': evCopy,
    'ev-del': el => { if (!confirm('Supprimer cet event ?')) return; emit('event_del', { id: el.dataset.id }); UI.ev = null; commit('Event supprimé'); },
    'save-settings': () => { emit('settings', { maxStacks: Math.max(1, +val('s-max') || 108), coverDays: Math.max(1, +val('s-cover') || 5) }); commit('✅ Réglages enregistrés'); },
    'add-block': () => { const n = val('nb').trim(); if (!n) return; if (!resOf(n)) emit('extra', { n }); commit('✅ Bloc ajouté'); },
    rename: () => askName(true),
    'set-name': () => { const n = val('nm').trim(); if (!n) return toast('Écris ton prénom ou ton pseudo.'); SY.who = n; lsSet('shopsite_sync', SY); closeModal(); render(); },
    'load-url': async () => { const u = val('url').trim(); if (!u) return toast('❌ Colle d\'abord un lien.'); S.settings.csvUrl = u; save(); try { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw 0; await ingest(await r.text(), 'lien Google Sheets'); } catch (_) { toast('❌ Lien inaccessible. Vérifie qu\'il est bien « publié sur le web » en CSV.'); } },
    export: () => download('sauvegarde-shop-' + C.dayKey(Date.now()) + '.json', JSON.stringify({ events: EV }, null, 1), 'application/json'),
    import: () => pickFile(t => { try { const r = JSON.parse(t); const evs = r.events || (r.blocks ? legacyToEvents(r) : null); if (!evs) throw 0; const have = new Set(EV.map(x => x.id)); evs.forEach(x => { if (!have.has(x.id)) { EV.push(x); OUT.add(x.id); } }); commit('✅ Sauvegarde restaurée'); } catch (_) { toast('❌ Fichier de sauvegarde invalide.'); } }),
    reset: async () => { if (!confirm('Tout effacer sur CE navigateur ? (données chargées, comptages en local). Si le partage est actif, les comptages de l\'équipe reviendront au prochain rafraîchissement.')) return; EV = []; OUT = new Set(); lsSet('shopsite_migrated', true); persistEv(); localStorage.removeItem(KEY); await IDB.set(null); S = DEF(); LOGS = []; rebuild(); recompute(); render(); toast('Effacé sur ce navigateur.'); }
  };
  document.addEventListener('click', ev => {
    const a = ev.target.closest('[data-act]'); if (a && ACT[a.dataset.act]) { ACT[a.dataset.act](a); if (a.dataset.act === 'goto') return; ev.preventDefault(); return; }
    const ed = ev.target.closest('[data-edit]'); if (ed) return openBlock(ed.dataset.edit);
    const b = ev.target.closest('[data-block]'); if (b) return goProfile('bloc', b.dataset.block);
    const p = ev.target.closest('[data-player]'); if (p) goProfile('joueur', p.dataset.player);
  });
  document.addEventListener('dragover', ev => { const d = ev.target.closest && ev.target.closest('#drop'); if (d) { ev.preventDefault(); d.classList.add('drag'); } });
  document.addEventListener('dragleave', ev => { const d = ev.target.closest && ev.target.closest('#drop'); if (d) d.classList.remove('drag'); });
  document.addEventListener('drop', ev => { const d = ev.target.closest && ev.target.closest('#drop'); if (!d) return; ev.preventDefault(); d.classList.remove('drag'); const f = ev.dataTransfer.files[0]; if (f) f.text().then(t => ingest(t, 'fichier ' + f.name)); });

  /* Page « Banque » (fichier banque.js) */
  if (window.BanqueModule) BanqueModule({ closeModal, P, ACT, TITLES, $, $$, e, fmt, gold, kpi, IDB, SYNC_URL, C, css, addChart: c => CH.push(c), dShort, dFmt, render, softRender, toast, modal, download, cur: () => cur, onBoot: fn => fn() });

  /* Thème */
  const setTheme = t => { document.documentElement.dataset.theme = t; try { localStorage.setItem('shopsite_theme', t); } catch (_) { } };
  let th = 'light'; try { th = localStorage.getItem('shopsite_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (_) { }
  setTheme(th);
  $('#theme').onclick = () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); render(); };

  /* ---------- Démarrage ---------- */
  (async function start() {
    { const s2 = await IDB.get('logs2'); if (s2 && s2.logs && s2.logs.length) { LOGS = s2.logs; S.meta.raw = s2.raw; } else { const saved = await IDB.get('logs'); if (saved && saved.length) { LOGS = saved; delete S.meta.raw; S.meta.len = 0; } } }
    recompute(); route(); askName();
    try { /* chargement automatique de data/logs.csv s'il existe (nécessite le lanceur) */
      const r = await fetch('data/logs.csv', { cache: 'no-store' });
      if (r.ok) { const t = await r.text(); if (t.length > 50 && t.length !== S.meta.len) await ingest(t, 'data/logs.csv'); }
    } catch (_) { }
    /* actualisation automatique depuis le lien Google Sheets publié (au démarrage, puis toutes les 10 min) */
        const refresh = async () => { if (document.hidden) return; if (scriptLogs && LOGS.length && S.meta.raw != null && Date.now() - lastCsv < 30 * 60 * 1000) return; lastCsv = Date.now(); const u = S.settings.csvUrl || DEFAULT_CSV; try { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) return; LASTSYNC = Date.now(); updateFoot(); const t = await r.text(); if (t.length !== (S.meta && S.meta.len)) { await ingest(t, 'lien Google Sheets (auto)', true); } } catch (_) { } };
    pull().then(refresh); setInterval(refresh, 30 * 1000); setInterval(() => { if (!document.hidden) pull(); }, 5 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (idbT) idbNow(); } else { pull(); refresh(); checkVersion(); } });
    window.addEventListener('pagehide', () => { if (idbT) idbNow(); });
    /* Mise à jour automatique : si une nouvelle version du site est en ligne, la page se recharge toute seule */
    let warned = false;
    async function checkVersion() {
      if (document.hidden) return;
      try {
        const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
        const j = await r.json(); if (!j.v || j.v === BUILD) return;
        if (location.search.indexOf('v=' + encodeURIComponent(j.v)) >= 0) return; // déjà rechargé pour cette version : pas de boucle
        if (busy()) { if (!warned) { warned = true; toast('🔄 Nouvelle version du site : la page se rechargera dès que tu auras fini de saisir.'); } return; }
        if (idbT) await idbNow();
        location.replace(location.pathname + '?v=' + encodeURIComponent(j.v) + location.hash);
      } catch (_) { }
    }
    checkVersion(); setInterval(checkVersion, 60 * 1000);
  })();
  window.__app = { get S() { return S; }, ingest, demoCSV, pull, get LIVE() { return LIVE; }, get ETAT() { return ETAT; }, get EV() { return EV; } };
})();
