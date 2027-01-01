/* Page « Banque » : l'or de la banque de la nation (N-Bank), à part du shop.
   Données : script Google (onglets Banque, Banque_Soldes, Banque_PIB), protégé par un code secret propre à la banque. */
window.BanqueModule = function (H) {
  'use strict';
  const { P, ACT, TITLES, $, $$, e, fmt, gold, kpi, IDB, SYNC_URL, C } = H;
  const G = '#3f9a68', O = '#d98a1c', B = '#2f7f9e', V = '#8264c4', R = '#c4524a', Y = '#d9a81c';
  const DAY = 86400000, HOUR = 3600000;
  const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
  const pad = n => String(n).padStart(2, '0');

  /* ---------- Données ---------- */
  const K = { code: 'shopsite_bcode' };
  const BK = { tx: [], so: [], pib: [], mo: {}, moN: 0, txN: 0, soN: 0, pibOk: false, code: '', err: '', etat: '', last: 0, loaded: false, busy: false };
  try { BK.code = localStorage.getItem(K.code) || ''; } catch (_) { }
  const BU = { nomo: false, sec: 'vue', range: 0, bucket: 'week', ot: 'all', oq: '', omin: '', op: 0, js: 'net', jq: '', cat: 'out' };
  const SECS = [['vue', "Vue d'ensemble"], ['flux', 'Entrées et sorties'], ['ops', 'Opérations'], ['joueurs', 'Joueurs'], ['cats', 'Catégories'], ['rythme', 'Rythme'], ['richesse', 'Richesse nationale'], ['suivi', 'Suivi']];

  const T = s => C.parseDate(s);
  function rowTx(r) { return { id: r[0], t: T(r[1]), d: r[1], type: r[2], v: Math.abs(C.num(r[3])), who: (r[4] || '').trim(), auth: (r[5] || '').trim(), motif: (r[6] || '').trim(), bal: r[7] === '' ? null : C.num(r[7]), src: r[8] }; }
  function rowSo(r) { return { t: T(r[0]), v: C.num(r[1]), s: r[2] }; }
  const cleanPib = A => A.filter((p, i) => p.pib > 0 && p.unites > 0 && p.hab > 0 && !(i > 0 && i < A.length - 1 && p.pib < 0.5 * Math.min(A[i - 1].pib, A[i + 1].pib)));
  function rowPib(r) { return { t: T(r[0]), nbank: C.num(r[1]), tbanks: C.num(r[2]), villes: C.num(r[3]), res: C.num(r[4]), hab: C.num(r[5]), terres: C.num(r[6]), unites: C.num(r[7]), pib: C.num(r[8]) }; }
  const sortT = a => a.sort((x, y) => x.t - y.t);

  async function loadLocal() {
    if (BK.loaded) return; BK.loaded = true;
    const s = await IDB.get('banque');
    if (s && s.tx) { BK.tx = s.tx; BK.so = s.so || []; BK.pib = cleanPib(s.pib || []); BK.txN = s.txN || 0; BK.soN = s.soN || 0; BK.mo = s.mo || {}; BK.moN = s.moN || 0; BK.pibOk = !!(s.pib && s.pib.length); }
  }
  const persist = () => IDB.set('banque', { tx: BK.tx, so: BK.so, pib: BK.pib, txN: BK.txN, soN: BK.soN, mo: BK.mo, moN: BK.moN });
  const applyMo = () => { BK.tx.forEach(x => { if (Object.prototype.hasOwnProperty.call(BK.mo, x.id)) x.motif = BK.mo[x.id]; }); };

  async function pullB(force) {
    if (!BK.code || BK.busy) return false;
    BK.busy = true; let changed = false;
    try {
      if (force) { BK.txN = 0; BK.soN = 0; BK.moN = 0; BK.mo = {}; BK.tx = []; BK.so = []; BK.pibOk = false; }
      const u = SYNC_URL + '?bank=1&bcode=' + encodeURIComponent(BK.code) + '&tx=' + BK.txN + '&so=' + BK.soN + '&mo=' + BK.moN + (BK.pibOk && Date.now() - (BK.pibT || 0) < 1200000 ? '' : '&pib=1') + '&_=' + Date.now();
      const r = await fetch(u); const j = await r.json();
      if (j.error === 'code' && !j.bank) { BK.err = 'Le script Google déployé ne connaît pas encore la page Banque. Dans Apps Script : remplace Code.gs par le nouveau fichier, puis Déployer > Gérer les déploiements > crayon > Version : Nouvelle version > Déployer.'; BK.ok = false; BK.bad = 'script'; return false; }
      if (j.error === 'code') { BK.err = 'Code incorrect : il doit être identique à la propriété BANQUE_CODE du script.'; BK.ok = false; BK.bad = 'code'; return false; }
      BK.bad = '';
      if (j.error) { BK.err = j.msg || 'Erreur du script'; BK.ok = false; return false; }
      BK.err = ''; BK.ok = true; BK.etat = j.etat || ''; BK.last = Date.now();
      if (j.tx && j.tx.rows.length) { BK.tx = BK.tx.concat(j.tx.rows.map(rowTx)); BK.txN = BK.txN + j.tx.rows.length; changed = true; }
      if (j.so && j.so.rows.length) { BK.so = BK.so.concat(j.so.rows.map(rowSo)); BK.soN = BK.soN + j.so.rows.length; changed = true; }
      if (j.mo && j.mo.rows.length) { j.mo.rows.forEach(r => { BK.mo[r[0]] = r[1]; }); BK.moN += j.mo.rows.length; changed = true; }
      if (j.pib && j.pib.length) { const np = cleanPib(sortT(j.pib.map(rowPib))); if (np.length !== BK.pib.length) changed = true; BK.pib = np; BK.pibOk = true; BK.pibT = Date.now(); }
      if (changed) { sortT(BK.tx); sortT(BK.so); applyMo(); persist(); }
    } catch (err) { BK.err = 'Le script Google ne répond pas : ' + (err && err.message || err); BK.ok = false; }
    finally { BK.busy = false; }
    return changed;
  }

  /* ---------- Calculs ---------- */
  const NOW = () => Date.now();
  function balAt(t) { const a = BK.so; if (!a.length || t < a[0].t) return null; let lo = 0, hi = a.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m].t <= t) lo = m; else hi = m - 1; } return a[lo].v; }
  const cur = () => BK.so.length ? BK.so[BK.so.length - 1] : null;
  const rangeFrom = () => BU.range ? NOW() - BU.range * DAY : 0;
  const inRange = () => { const f = rangeFrom(); return f ? BK.tx.filter(x => x.t >= f) : BK.tx; };
  const who = x => x.who || x.auth || '?';
  function parts(t) { const f = parts.f || (parts.f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })); const o = {}; f.formatToParts(new Date(t)).forEach(p => { o[p.type] = p.value; }); return { wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday), h: +o.hour }; }
  const dayKey = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const weekKey = t => { const d = new Date(dayKey(t) + 'T12:00:00Z'); const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd); return d.toISOString().slice(0, 10); };
  const monthKey = t => dayKey(t).slice(0, 7);
  const bucketKey = (t, b) => b === 'month' ? monthKey(t) : b === 'day' ? dayKey(t) : weekKey(t);
  const dayLbl = k => { const p = k.split('-'); return p.length === 3 ? p[2] + '/' + p[1] : p[1] + '/' + p[0].slice(2); };

  /* catégories (d'après le motif noté par les trésoriers) : règles dans l'ordre, la première qui correspond gagne */
  const CATS = [
    ['Remboursements', /rembours/i],
    ['Dons', /\bdon\b|donation|dono|legs/i],
    ['Événements et concours', /tombola|concours|course|casino|alpajino|dividende|event|prix|loterie/i],
    ['Expansion (claims, villes)', /claim|ville|création|creation|colonie|rachat|royan|pornic|plateforme|monaco|talvi|arles|bordeaux|castellane|slavonia|dijon/i],
    ['Renflouement des banques de villes', /renflou|remplissage|banque de ville|t-?bank/i],
    ['Guerre et défense', /guerre|shield|franceaid|aid\b|armée|armee/i],
    ['Commandes et shop', /commande|amazon|livraison|restock|shop|bois|sable|sand|stone|pierre|bulk|congo|baleares|cuba|oceania|maji|france travail|ghg|trim|laine|tuff|blackstone|deepslate|netherite|andesite|gravier|carotte|fireworks|betonex|magma|grass|stuff|fournisseur|excavation|courses/i],
    ['Impôts et recettes', /imp[oô]t|isf|taxe/i]
  ];
  function catOf(x) { const m = x.motif || ''; for (const c of CATS) if (c[1].test(m)) return c[0]; if (!m) return x.type === 'depot' ? 'Impôts et recettes' : 'Sans motif'; return 'Autres'; }

  /* ---------- Graphiques ---------- */
  function fmtTick(v, span) { const d = new Date(v); return span > 200 * DAY ? d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit', timeZone: 'Europe/Paris' }) : span > 3 * DAY ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' }) : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }); }
  function timeChart(id, datasets, o) {
    if (typeof Chart === 'undefined') return; const el = document.getElementById(id); if (!el) return; o = o || {};
    const all = datasets.flatMap(d => d.data); if (!all.length) return;
    const mn = o.min != null ? o.min : Math.min(...all.map(p => p.x)), mx = o.max != null ? o.max : Math.max(...all.map(p => p.x)), span = mx - mn;
    const txt = H.css('--muted'), grid = H.css('--border');
    H.addChart(new Chart(el, { type: 'line', data: { datasets: datasets.map(d => Object.assign({ parsing: false, normalized: true, pointRadius: 0, borderWidth: 2, tension: 0, fill: false }, d)) },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { decimation: { enabled: true, algorithm: 'lttb', samples: 700 }, legend: { display: datasets.length > 1, labels: { color: txt, boxWidth: 12 } },
          tooltip: { callbacks: { title: i => new Date(i[0].parsed.x).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' }), label: c => ' ' + (c.dataset.label ? c.dataset.label + ' : ' : '') + fmt(c.parsed.y) + ' g' } } },
        scales: { x: { type: 'linear', min: mn, max: mx, grid: { display: false }, ticks: { color: txt, maxRotation: 0, autoSkipPadding: 28, maxTicksLimit: 9, callback: v => fmtTick(v, span) } },
          y: { beginAtZero: !!o.zero, stacked: !!o.stack, grid: { color: grid }, ticks: { color: txt, callback: v => fmt(v) } } } } }));
  }
  function barChart(id, labels, datasets, o) {
    o = o || {}; if (typeof Chart === 'undefined') return; const el = document.getElementById(id); if (!el) return;
    const txt = H.css('--muted'), grid = H.css('--border');
    H.addChart(new Chart(el, { type: o.type || 'bar', data: { labels, datasets }, options: { responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, indexAxis: o.h ? 'y' : 'x',
      plugins: { legend: { display: datasets.length > 1 || o.type === 'doughnut', labels: { color: txt, boxWidth: 12 } }, tooltip: { callbacks: { label: c => ' ' + (c.dataset.label ? c.dataset.label + ' : ' : '') + fmt(c.parsed.y != null && !o.h ? c.parsed.y : c.parsed.x != null ? c.parsed.x : c.parsed) + ' g' } } },
      scales: o.type === 'doughnut' ? {} : { x: { stacked: !!o.stack, grid: { display: false }, ticks: { color: txt, maxRotation: 0, autoSkipPadding: 12 } }, y: { stacked: !!o.stack, grid: { color: grid }, ticks: { color: txt, callback: v => typeof v === 'number' ? fmt(v) : v } } } } }));
  }

  /* ---------- Page ---------- */
  const ago = t => { const m = Math.round((NOW() - t) / 60000); return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 2880 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; };
  const pills = (items, act, curv, key) => `<div class="pills">${items.map(i => `<button class="pill ${String(curv) === String(i[0]) ? 'on' : ''}" data-act="${act}" data-${key || 'v'}="${i[0]}">${i[1]}</button>`).join('')}</div>`;
  const rangePills = () => pills([[7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [0, 'Tout']], 'bk-range', BU.range);

  const setup = msg => `<div class="hero"><h2>🏛️ Code de la banque</h2><p>Cette page est protégée par un code propre à la banque (le même que la propriété <b>BANQUE_CODE</b> de ton script Google). Tu ne le tapes qu'une fois sur cet appareil.</p>
    ${msg ? `<div class="callout warn">${e(msg)}</div>` : ''}<div class="row" style="justify-content:center;gap:8px;margin-top:12px"><input class="field" id="bk-code" type="password" placeholder="Code secret de la banque" style="max-width:280px"><button class="btn primary" data-act="bk-code">Entrer</button></div></div>`;

  P.banque = () => {
    if (!BK.code) return setup('');
    if (!BK.tx.length && !BK.so.length) {
      if (BK.bad === 'code' || BK.bad === 'script') return setup(BK.err) + (BK.bad === 'code' ? '' : '');
      return (BK.err ? `<div class="callout warn">⚠️ ${e(BK.err)}</div>` : '') + `<div class="hero"><h2>⏳ Chargement de la banque…</h2><p>${BK.last ? 'Le script répond, mais les onglets « Banque » et « Banque_Soldes » sont vides : importe les 3 fichiers CSV dans ton Google Sheet.' : 'Les données arrivent depuis ton script Google.'}</p><div class="row" style="justify-content:center;gap:8px"><button class="btn primary" data-act="bk-now">Réessayer</button><button class="btn" data-act="bk-reset">Changer le code</button></div>${BK.etat ? `<p class="hint">Synchro API : ${e(BK.etat)}</p>` : ''}</div>`;
    }
    const sec = SECS.some(s => s[0] === BU.sec) ? BU.sec : 'vue';
    return `<div class="tabs mt">${SECS.map(s => `<button class="tab ${s[0] === sec ? 'on' : ''}" data-act="bk-sec" data-s="${s[0]}">${s[1]}</button>`).join('')}</div>${BK.err ? `<div class="callout warn mt">⚠️ ${e(BK.err)}</div>` : ''}${V_[sec]()}`;
  };

  const V_ = {
    vue: () => {
      const c = cur(), now = NOW(), v = c ? c.v : 0;
      const d = (ms) => { const b = balAt(now - ms); return b == null ? null : v - b; };
      const d1 = d(DAY), d7 = d(7 * DAY), d30 = d(30 * DAY);
      const hi = BK.so.reduce((b, x) => !b || x.v > b.v ? x : b, null), lo = BK.so.filter(x => x.t > BK.so[0].t + DAY).reduce((b, x) => !b || x.v < b.v ? x : b, null);
      const first = BK.so[0], days = Math.max(1, (now - first.t) / DAY), perDay = (v - first.v) / days;
      const f30 = BK.tx.filter(x => x.t >= now - 30 * DAY), in30 = f30.filter(x => x.type === 'depot').reduce((s, x) => s + x.v, 0), out30 = f30.filter(x => x.type === 'retrait').reduce((s, x) => s + x.v, 0);
      const dl = (x, p) => x == null ? '—' : sgn(x) + ' g';
      const dsub = (x, ms) => { if (x == null) return 'pas assez d\'historique'; const b = v - x; return b > 0 ? (x >= 0 ? '+' : '−') + nf1.format(Math.abs(x) / b * 100) + ' %' : '&nbsp;'; };
      const sm = BK.tx.filter(x => !x.motif && x.src !== 'discord' && x.t >= now - 14 * DAY).length;
      return (sm ? `<div class="callout mt">📝 <b>${sm} opération(s) récente(s) sans motif.</b> <button class="btn sm" data-act="bk-nomo">Les renseigner</button></div>` : '') + `<div class="grid g4 mt">${kpi('gold', 'Or dans la banque', gold(v), c ? 'dernier mouvement ' + ago(c.t) + (BK.last ? ' · vérifié à ' + new Date(BK.last).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }) : '') : '')}${kpi(d1 >= 0 ? 'green' : 'orange', 'Sur 24 heures', dl(d1), dsub(d1))}${kpi(d7 >= 0 ? 'green' : 'orange', 'Sur 7 jours', dl(d7), dsub(d7))}${kpi(d30 >= 0 ? 'green' : 'orange', 'Sur 30 jours', dl(d30), dsub(d30))}</div>
      <div class="grid g4 mt">${kpi('violet', 'Record', hi ? gold(hi.v) : '—', hi ? 'le ' + H.dShort(hi.t) : '')}${kpi('', 'Plus bas (depuis le début)', lo ? gold(lo.v) : '—', lo ? 'le ' + H.dShort(lo.t) : '')}${kpi('green', 'Croissance moyenne', sgn(perDay) + ' g/jour', 'depuis le ' + H.dShort(first.t))}${kpi('orange', 'Flux sur 30 jours', sgn(in30 - out30) + ' g', fmt(in30) + ' entrés · ' + fmt(out30) + ' sortis')}</div>
      <div class="card mt"><div class="row"><h2 class="sp">📈 Or de la banque dans le temps</h2>${rangePills()}</div><p class="hint">Chaque point est un solde réel. Avant août 2026, l'historique est reconstitué à partir des messages Discord et de l'ancien graphique : il est approximatif.</p><div class="chart" style="height:380px"><canvas id="bk-c1"></canvas></div></div>
      <div class="grid g2 mt"><div class="card"><h2>📅 Variation par semaine</h2><p class="hint">Solde en fin de semaine moins solde en début de semaine</p><div class="chart"><canvas id="bk-c2"></canvas></div></div>
      <div class="card"><h2>🗓️ Solde en fin de mois</h2><p class="hint">Dernier solde connu de chaque mois</p><div class="chart"><canvas id="bk-c3"></canvas></div></div></div>`;
    },
    flux: () => {
      const L = inRange(), ins = L.filter(x => x.type === 'depot'), outs = L.filter(x => x.type === 'retrait'), sI = ins.reduce((s, x) => s + x.v, 0), sO = outs.reduce((s, x) => s + x.v, 0);
      const bigI = ins.reduce((b, x) => !b || x.v > b.v ? x : b, null), bigO = outs.reduce((b, x) => !b || x.v > b.v ? x : b, null);
      const dd = L.length ? Math.max(1, (L[L.length - 1].t - L[0].t) / DAY) : 1;
      return `<div class="row mt"><span class="sp muted">Période :</span>${rangePills()}</div>
      <div class="grid g4 mt">${kpi('green', 'Entrées', gold(sI), fmt(ins.length) + ' dépôts')}${kpi('orange', 'Sorties', gold(sO), fmt(outs.length) + ' retraits')}${kpi(sI >= sO ? 'green' : 'orange', 'Flux net', sgn(sI - sO) + ' g', 'entrées − sorties')}${kpi('', 'Opérations par jour', nf1.format(L.length / dd), 'moyenne sur la période')}</div>
      <div class="grid g4 mt">${kpi('gold', 'Plus gros dépôt', bigI ? gold(bigI.v) : '—', bigI ? e(who(bigI)) + ' · ' + H.dShort(bigI.t) : '')}${kpi('violet', 'Plus gros retrait', bigO ? gold(bigO.v) : '—', bigO ? e(who(bigO)) + ' · ' + H.dShort(bigO.t) : '')}${kpi('', 'Dépôt moyen', ins.length ? gold(sI / ins.length) : '—', '')}${kpi('', 'Retrait moyen', outs.length ? gold(sO / outs.length) : '—', '')}</div>
      <div class="card mt"><div class="row"><h2 class="sp">📊 Entrées et sorties</h2>${pills([['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois']], 'bk-bucket', BU.bucket, 'b')}</div><p class="hint">En or (g). Les impôts ne sont notés dans le Discord que depuis août : avant, les entrées sont sous-estimées.</p><div class="chart" style="height:340px"><canvas id="bk-f1"></canvas></div></div>
      <div class="card mt"><h2>💹 Flux net cumulé</h2><p class="hint">Entrées − sorties, additionnées au fil du temps</p><div class="chart"><canvas id="bk-f2"></canvas></div></div>`;
    },
    ops: () => `<div class="card mt"><div class="row" style="gap:8px;flex-wrap:wrap"><input class="field" id="bk-oq" placeholder="Chercher un joueur, un motif…" value="${e(BU.oq)}" style="max-width:260px"><select class="field" id="bk-ot" style="width:auto"><option value="all" ${BU.ot === 'all' ? 'selected' : ''}>Dépôts et retraits</option><option value="depot" ${BU.ot === 'depot' ? 'selected' : ''}>Dépôts</option><option value="retrait" ${BU.ot === 'retrait' ? 'selected' : ''}>Retraits</option></select><input class="field" id="bk-omin" type="number" min="0" placeholder="Montant min (g)" value="${e(BU.omin)}" style="max-width:150px"><label class="row" style="gap:6px"><input type="checkbox" id="bk-onomo" ${BU.nomo ? 'checked' : ''}> Sans motif (${fmt(BK.tx.filter(x => !x.motif).length)})</label><span class="sp"></span><button class="btn" data-act="bk-csv">Exporter en CSV</button></div><div id="bk-ops" class="mt"></div></div>`,
    joueurs: () => {
      const L = inRange(), M = new Map();
      L.forEach(x => { const k = who(x).toLowerCase(); const r = M.get(k) || { n: who(x), in: 0, out: 0, ni: 0, no: 0, last: 0 }; if (x.type === 'depot') { r.in += x.v; r.ni++; } else { r.out += x.v; r.no++; } r.last = Math.max(r.last, x.t); M.set(k, r); });
      const A = Array.from(M.values()).map(r => Object.assign(r, { net: r.in - r.out, tot: r.in + r.out })).filter(r => !BU.jq || r.n.toLowerCase().includes(BU.jq.toLowerCase()));
      const key = { net: 'net', in: 'in', out: 'out', tot: 'tot', last: 'last' }[BU.js] || 'net'; A.sort((a, b) => key === 'out' || key === 'net' && false ? b[key] - a[key] : b[key] - a[key]);
      return `<div class="row mt"><span class="sp muted">Période :</span>${rangePills()}</div>
      <div class="grid g2 mt"><div class="card"><h2>🏆 Qui retire le plus</h2><div class="chart"><canvas id="bk-j1"></canvas></div></div><div class="card"><h2>💰 Qui dépose le plus</h2><div class="chart"><canvas id="bk-j2"></canvas></div></div></div>
      <div class="card mt"><div class="row" style="gap:8px;flex-wrap:wrap"><h2 class="sp">👥 Tous les joueurs (${A.length})</h2><input class="field" id="bk-jq" placeholder="Chercher un joueur" value="${e(BU.jq)}" style="max-width:220px">${pills([['net', 'Solde net'], ['in', 'Déposé'], ['out', 'Retiré'], ['tot', 'Volume'], ['last', 'Récent']], 'bk-js', BU.js)}</div>
      <div class="scroll mt" style="max-height:520px;overflow:auto"><table class="tbl"><thead><tr><th>Joueur</th><th class="num">Déposé</th><th class="num">Retiré</th><th class="num">Net pour la banque</th><th class="num hm">Opérations</th><th class="hm">Dernière</th></tr></thead><tbody>${A.slice(0, 200).map(r => `<tr><td><a class="plink" href="#" data-act="bk-who" data-n="${e(r.n)}">${e(r.n)}</a></td><td class="num">${fmt(r.in)}</td><td class="num">${fmt(r.out)}</td><td class="num" style="color:${r.net >= 0 ? G : R}">${sgn(r.net)}</td><td class="num hm">${r.ni + r.no}</td><td class="hm">${H.dShort(r.last)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Aucun joueur.</td></tr>'}</tbody></table></div>
      <p class="hint mt">Avant décembre, les trésoriers notaient les opérations à la main : le nom est alors celui de la personne qui a écrit le message.</p></div>`;
    },
    cats: () => {
      const L = inRange().filter(x => x.type === (BU.cat === 'in' ? 'depot' : 'retrait')), M = new Map(), mo = new Map();
      L.forEach(x => { const c = catOf(x); const r = M.get(c) || { c, v: 0, n: 0, big: null }; r.v += x.v; r.n++; if (!r.big || x.v > r.big.v) r.big = x; M.set(c, r); });
      const A = Array.from(M.values()).sort((a, b) => b.v - a.v), tot = A.reduce((s, r) => s + r.v, 0) || 1;
      const autres = {}; L.filter(x => catOf(x) === 'Autres').forEach(x => { const k = (x.motif || '(sans motif)').toLowerCase().slice(0, 50); autres[k] = (autres[k] || 0) + x.v; });
      const topA = Object.entries(autres).sort((a, b) => b[1] - a[1]).slice(0, 12);
      return `<div class="row mt"><span class="sp muted">Période :</span>${rangePills()}<span class="muted">·</span>${pills([['out', 'Dépenses (retraits)'], ['in', 'Recettes (dépôts)']], 'bk-cat', BU.cat)}</div>
      <p class="hint">Les catégories sont devinées à partir des motifs que les trésoriers ont notés (mots-clés). Les retraits sans motif noté sont comptés à part (« Sans motif »).</p>
      <div class="grid g2 mt"><div class="card"><h2>🥧 Répartition</h2><div class="chart"><canvas id="bk-k1"></canvas></div></div><div class="card"><h2>📆 Par mois</h2><div class="chart"><canvas id="bk-k2"></canvas></div></div></div>
      <div class="card mt"><h2>Détail par catégorie</h2><table class="tbl mt"><thead><tr><th>Catégorie</th><th class="num">Total</th><th class="num">Part</th><th class="num hm">Opérations</th><th class="hm">Plus gros</th></tr></thead><tbody>${A.map(r => `<tr><td><b>${e(r.c)}</b></td><td class="num">${fmt(r.v)} g</td><td class="num">${Math.round(r.v / tot * 100)} %</td><td class="num hm">${r.n}</td><td class="hm">${fmt(r.big.v)} g <span class="muted">${e(r.big.motif || '')}</span></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Rien sur cette période.</td></tr>'}</tbody></table></div>
      ${topA.length ? `<div class="card mt"><h2>Ce qui reste dans « Autres »</h2><p class="hint">Si tu vois ici des motifs qui reviennent, dis-moi à quelle catégorie ils vont et je les range.</p><table class="tbl mt"><tbody>${topA.map(a => `<tr><td>${e(a[0])}</td><td class="num">${fmt(a[1])} g</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    },
    rythme: () => {
      const L = inRange(); if (!L.length) return '<div class="callout mt">Pas d\'opération sur cette période.</div>';
      const wd = [0, 1, 2, 3, 4, 5, 6].map(() => ({ i: 0, o: 0, n: 0 })), hr = Array.from({ length: 24 }, () => ({ i: 0, o: 0, n: 0 })), days = new Map();
      L.forEach(x => { const p = parts(x.t); const a = wd[p.wd], b = hr[p.h]; [a, b].forEach(z => { if (x.type === 'depot') z.i += x.v; else z.o += x.v; z.n++; }); const k = dayKey(x.t), d = days.get(k) || { k, n: 0, net: 0, vol: 0 }; d.n++; d.vol += x.v; d.net += x.type === 'depot' ? x.v : -x.v; days.set(k, d); });
      const top = Array.from(days.values()).sort((a, b) => b.vol - a.vol).slice(0, 8);
      return `<div class="row mt"><span class="sp muted">Période :</span>${rangePills()}</div>
      <div class="grid g2 mt"><div class="card"><h2>📅 Par jour de la semaine</h2><p class="hint">Volume d'or déposé et retiré (g)</p><div class="chart"><canvas id="bk-r1"></canvas></div></div><div class="card"><h2>🕒 Par heure</h2><p class="hint">Heure de Paris</p><div class="chart"><canvas id="bk-r2"></canvas></div></div></div>
      <div class="card mt"><h2>Les jours les plus chargés</h2><table class="tbl mt"><thead><tr><th>Jour</th><th class="num">Opérations</th><th class="num">Volume</th><th class="num">Net</th></tr></thead><tbody>${top.map(d => `<tr><td>${H.dShort(Date.parse(d.k + 'T12:00:00'))}</td><td class="num">${d.n}</td><td class="num">${fmt(d.vol)} g</td><td class="num" style="color:${d.net >= 0 ? G : R}">${sgn(d.net)}</td></tr>`).join('')}</tbody></table></div>`;
    },
    richesse: () => {
      const A = BK.pib; if (!A.length) return '<div class="callout mt">Pas encore de relevé de richesse nationale.</div>';
      const l = A[A.length - 1], f = A[0], gr = f.pib ? (l.pib - f.pib) / f.pib * 100 : 0;
      const cr = p => 5120 + 64 * (p.villes || 0), cv = p => 64 * (p.villes || 0);
      const ref = A.filter(p => p.t <= l.t - 7 * 864e5).pop() || (A.length > 1 ? A[A.length - 2] : null);
      const dl = (a, b) => { if (!ref) return '<td class="num">—</td>'; const d = a - b; return `<td class="num" style="color:${d >= 0 ? G : R}">${sgn(d)} g</td>`; };
      const lignes = [
        ['🏦', 'N-Bank', l.nbank, ref && ref.nbank, ''],
        ['🏙️', 'T-Banks', l.tbanks, ref && ref.tbanks, fmt(l.villes) + ' villes'],
        ['👤', 'Résidents', l.res, ref && ref.res, fmt(l.hab) + ' résidents'],
        ['🗺️', 'Chunks', l.terres, ref && ref.terres, fmt(l.unites) + ' chunks'],
        ['🏗️', 'Coûts de création', cr(l), ref && cr(ref), 'Nation ' + fmt(5120) + ' g · Villes ' + fmt(cv(l)) + ' g']
      ];
      return `<div class="grid g4 mt">${kpi('gold', 'Richesse totale', gold(l.pib), 'au ' + H.dShort(l.t))}${kpi('green', 'Part de la N-Bank', nf1.format(l.nbank / l.pib * 100) + ' %', gold(l.nbank))}${kpi('', 'Par habitant', gold(l.pib / (l.hab || 1)), fmt(l.hab) + ' habitants')}${kpi(gr >= 0 ? 'green' : 'orange', 'Depuis le ' + H.dShort(f.t), (gr >= 0 ? '+' : '−') + Math.round(Math.abs(gr)) + ' %', 'de ' + gold(f.pib) + ' à ' + gold(l.pib))}</div>
      <div class="card mt"><h2>📊 PIB de la France</h2><p class="hint">Les mêmes postes que la commande /pib du bot${ref ? ', avec l\'évolution depuis le ' + H.dShort(ref.t) : ''}.</p>
      <table class="tbl mt"><thead><tr><th>Poste</th><th>Détail</th><th class="num">Montant</th><th class="num">Part</th><th class="num">Évolution</th></tr></thead><tbody>${lignes.map(r => `<tr><td>${r[0]} <b>${r[1]}</b></td><td class="hint">${r[4]}</td><td class="num">${fmt(r[2])} g</td><td class="num">${nf1.format(r[2] / l.pib * 100)} %</td>${dl(r[2], r[3] || 0)}</tr>`).join('')}<tr><td>💰 <b>Total</b></td><td></td><td class="num"><b>${fmt(l.pib)} g</b></td><td class="num">100 %</td>${dl(l.pib, ref ? ref.pib : 0)}</tr></tbody></table>
      <p class="hint mt">Calcul du bot : 1er chunk d'une ville = 64 g, chunks suivants = 16 g, nation = 5 120 g, ville = 64 g.</p></div>
      <div class="grid g4 mt">${kpi('', 'Par ville', gold(l.pib / (l.villes || 1)), fmt(l.villes) + ' villes')}${kpi('', 'Banque moyenne d\'une ville', gold(l.tbanks / (l.villes || 1)), 'T-Banks ÷ villes')}${kpi('', 'Or moyen d\'un résident', gold(l.res / (l.hab || 1)), 'or en poche')}${kpi('', 'Chunks par ville', nf1.format(l.unites / (l.villes || 1)), fmt(l.unites) + ' chunks · ' + nf1.format(l.unites / (l.hab || 1)) + ' par résident')}</div>
      <div class="card mt"><h2>🌍 La richesse de la nation, par poche</h2><p class="hint">N-Bank, banques de villes, or des résidents, valeur des chunks et coûts de création.</p><div class="chart" style="height:380px"><canvas id="bk-w1"></canvas></div></div>
      <div class="grid g2 mt"><div class="card"><h2>🏙️ Banques de villes</h2><div class="chart"><canvas id="bk-w2"></canvas></div></div><div class="card"><h2>👤 Or des résidents</h2><div class="chart"><canvas id="bk-w3"></canvas></div></div>
      <div class="card"><h2>🗺️ Chunks</h2><div class="chart"><canvas id="bk-w4"></canvas></div></div><div class="card"><h2>👥 Résidents</h2><div class="chart"><canvas id="bk-w5"></canvas></div></div>
      <div class="card"><h2>🏙️ Villes</h2><div class="chart"><canvas id="bk-w6"></canvas></div></div><div class="card"><h2>🪙 Richesse par habitant</h2><div class="chart"><canvas id="bk-w7"></canvas></div></div></div>`;
    },
    suivi: () => {
      const c = cur();
      return `<div class="grid g2 mt"><div class="card"><h2>🔌 Connexion</h2><table class="tbl"><tbody><tr><td>Dernière lecture du script</td><td>${BK.last ? 'il y a ' + Math.round((NOW() - BK.last) / 1000) + ' s' : '—'}</td></tr><tr><td>Dernier solde connu</td><td>${c ? gold(c.v) + ' · ' + ago(c.t) + ' (' + e(c.s) + ')' : '—'}</td></tr><tr><td>Opérations en mémoire</td><td>${fmt(BK.tx.length)}</td></tr><tr><td>Soldes en mémoire</td><td>${fmt(BK.so.length)}</td></tr><tr><td>Synchro API (côté Google)</td><td>${e(BK.etat || '—')}</td></tr></tbody></table>
      ${BK.err ? `<div class="callout warn mt">⚠️ ${e(BK.err)}</div>` : ''}<div class="row mt" style="gap:8px"><button class="btn primary" data-act="bk-now">Actualiser maintenant</button><button class="btn" data-act="bk-force">Tout recharger</button><button class="btn" data-act="bk-reset">Changer le code</button></div></div>
      <div class="card"><h2>ℹ️ D'où viennent les données</h2><ul class="hint" style="padding-left:18px;line-height:1.7"><li><b>Depuis décembre</b> : le script lit l'API EarthMC toutes les minutes (solde de la nation et historique des dépôts/retraits).</li><li><b>De juin à début décembre</b> : les messages « + » et « − » des trésoriers dans le Discord, recalés sur les soldes connus (relevés PIB du bot, rapports hebdomadaires).</li><li><b>Avant août</b> : les impôts n'étaient pas notés un par un, ils sont lissés entre deux soldes connus, et le début vient de l'ancien graphique. Cette partie est approximative.</li><li>Les blagues du Discord (« -15 000 cadeau pour l'empereur ») sont écartées.</li></ul></div></div>`;
    }
  };

  /* ---------- Table des opérations ---------- */
  function opsList() {
    const q = BU.oq.trim().toLowerCase(), mn = Number(BU.omin) || 0;
    return BK.tx.filter(x => (BU.ot === 'all' || x.type === BU.ot) && x.v >= mn && (!BU.nomo || !x.motif) && (!q || (who(x) + ' ' + x.motif + ' ' + x.auth).toLowerCase().includes(q))).slice().reverse();
  }
  function opsRows() {
    const box = $('#bk-ops'); if (!box) return; const L = opsList(), per = 50, pages = Math.max(1, Math.ceil(L.length / per)); BU.op = Math.min(BU.op, pages - 1);
    const sl = L.slice(BU.op * per, BU.op * per + per);
    box.innerHTML = `<div class="muted">${fmt(L.length)} opération(s)</div><div class="scroll mt" style="overflow:auto"><table class="tbl"><thead><tr><th>Date</th><th>Joueur</th><th class="num">Montant</th><th>Motif</th><th class="num hm">Solde après</th><th class="hm">Source</th></tr></thead><tbody>${sl.map(x => `<tr><td>${H.dFmt(x.t)}</td><td>${e(who(x))}${x.who && x.auth && x.auth !== x.who ? ' <span class="muted">(noté par ' + e(x.auth) + ')</span>' : ''}</td><td class="num" style="color:${x.type === 'depot' ? G : R};white-space:nowrap">${x.type === 'depot' ? '+' : '−'}${fmt(x.v)} g</td><td>${x.motif ? e(x.motif) + ' <a href="#" class="plink" data-act="bk-mot" data-id="' + e(x.id) + '" title="Modifier le motif">✏️</a>' : '<button class="btn sm" data-act="bk-mot" data-id="' + e(x.id) + '">+ Motif</button>'}</td><td class="num hm">${x.bal != null ? fmt(x.bal) : '—'}</td><td class="hm muted">${e(x.src)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Aucune opération.</td></tr>'}</tbody></table></div>
    <div class="row mt" style="justify-content:center;gap:8px"><button class="btn sm" data-act="bk-op" data-d="-1" ${BU.op <= 0 ? 'disabled' : ''}>← Précédent</button><span class="muted">Page ${BU.op + 1} / ${pages}</span><button class="btn sm" data-act="bk-op" data-d="1" ${BU.op >= pages - 1 ? 'disabled' : ''}>Suivant →</button></div>`;
  }

  /* ---------- Graphiques après affichage ---------- */
  P.banque.after = () => {
    const sec = BU.sec;
    if (sec === 'ops') { opsRows(); const q = $('#bk-oq'); if (q) q.oninput = () => { BU.oq = q.value; BU.op = 0; opsRows(); }; const t = $('#bk-ot'); if (t) t.onchange = () => { BU.ot = t.value; BU.op = 0; opsRows(); }; const nm = $('#bk-onomo'); if (nm) nm.onchange = () => { BU.nomo = nm.checked; BU.op = 0; opsRows(); }; const m = $('#bk-omin'); if (m) m.oninput = () => { BU.omin = m.value; BU.op = 0; opsRows(); }; }
    if (sec === 'joueurs') { const q = $('#bk-jq'); if (q) q.onchange = () => { BU.jq = q.value; H.render(); }; }
    if (!BK.so.length && !BK.tx.length) return;
    if (sec === 'vue') {
      const f = rangeFrom(), S = BK.so.filter(x => x.t >= f), pre = f ? balAt(f) : null, pts = (pre != null ? [{ x: f, y: pre }] : []).concat(S.map(x => ({ x: x.t, y: x.v })));
      const last = cur(); if (last && pts.length) pts.push({ x: Math.max(NOW(), last.t), y: last.v });
      const ctx = document.getElementById('bk-c1'); let fill = 'rgba(217,168,28,.15)';
      timeChart('bk-c1', [{ label: 'N-Bank', data: pts, borderColor: Y, backgroundColor: fill, fill: 'origin', borderWidth: 2 }]);
      const wk = new Map(); BK.so.forEach(x => { const k = weekKey(x.t); const r = wk.get(k) || { a: x.v, b: x.v }; r.b = x.v; wk.set(k, r); });
      let prev = null; const ks = Array.from(wk.keys()).sort(), dl = [], lb = [];
      ks.forEach(k => { const r = wk.get(k); const start = prev != null ? prev : r.a; dl.push(r.b - start); lb.push(dayLbl(k)); prev = r.b; });
      const n = Math.min(40, ks.length); barChart('bk-c2', lb.slice(-n), [{ label: 'Variation', data: dl.slice(-n), backgroundColor: dl.slice(-n).map(v => v >= 0 ? G : R) }]);
      const mo = new Map(); BK.so.forEach(x => mo.set(monthKey(x.t), x.v)); barChart('bk-c3', Array.from(mo.keys()).map(k => dayLbl(k)), [{ label: 'Solde', data: Array.from(mo.values()), backgroundColor: B }]);
    }
    if (sec === 'flux') {
      const L = inRange(), M = new Map(); L.forEach(x => { const k = bucketKey(x.t, BU.bucket), r = M.get(k) || { i: 0, o: 0 }; if (x.type === 'depot') r.i += x.v; else r.o += x.v; M.set(k, r); });
      const ks = Array.from(M.keys()).sort(); barChart('bk-f1', ks.map(dayLbl), [{ label: 'Entrées', data: ks.map(k => M.get(k).i), backgroundColor: G }, { label: 'Sorties', data: ks.map(k => -M.get(k).o), backgroundColor: R }], { stack: true });
      let c = 0; const pts = L.map(x => ({ x: x.t, y: (c += x.type === 'depot' ? x.v : -x.v) }));
      timeChart('bk-f2', [{ label: 'Flux net cumulé', data: pts, borderColor: B, borderWidth: 2 }]);
    }
    if (sec === 'joueurs') {
      const L = inRange(), M = new Map(); L.forEach(x => { const k = who(x).toLowerCase(), r = M.get(k) || { n: who(x), i: 0, o: 0 }; if (x.type === 'depot') r.i += x.v; else r.o += x.v; M.set(k, r); });
      const A = Array.from(M.values()); const to = A.sort((a, b) => b.o - a.o).slice(0, 10), ti = A.sort((a, b) => b.i - a.i).slice(0, 10);
      barChart('bk-j1', to.map(r => r.n), [{ label: 'Retiré', data: to.map(r => r.o), backgroundColor: R }], { h: true }); barChart('bk-j2', ti.map(r => r.n), [{ label: 'Déposé', data: ti.map(r => r.i), backgroundColor: G }], { h: true });
    }
    if (sec === 'cats') {
      const L = inRange().filter(x => x.type === (BU.cat === 'in' ? 'depot' : 'retrait')), M = new Map(), mo = new Map(), names = [];
      L.forEach(x => { const c = catOf(x); M.set(c, (M.get(c) || 0) + x.v); const k = monthKey(x.t); if (!mo.has(k)) mo.set(k, {}); mo.get(k)[c] = (mo.get(k)[c] || 0) + x.v; if (!names.includes(c)) names.push(c); });
      const pal = [G, O, B, V, R, Y, '#6b7a72', '#c46ba0'], cs = Array.from(M.entries()).sort((a, b) => b[1] - a[1]);
      barChart('bk-k1', cs.map(c => c[0]), [{ data: cs.map(c => c[1]), backgroundColor: cs.map((c, i) => pal[i % pal.length]) }], { type: 'doughnut' });
      const ks = Array.from(mo.keys()).sort(); barChart('bk-k2', ks.map(dayLbl), cs.map((c, i) => ({ label: c[0], data: ks.map(k => mo.get(k)[c[0]] || 0), backgroundColor: pal[i % pal.length] })), { stack: true });
    }
    if (sec === 'rythme') {
      const L = inRange(); if (!L.length) return; const wd = [0, 1, 2, 3, 4, 5, 6].map(() => ({ i: 0, o: 0 })), hr = Array.from({ length: 24 }, () => ({ i: 0, o: 0 }));
      L.forEach(x => { const p = parts(x.t); [wd[p.wd], hr[p.h]].forEach(z => { if (x.type === 'depot') z.i += x.v; else z.o += x.v; }); });
      barChart('bk-r1', ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'], [{ label: 'Déposé', data: wd.map(z => z.i), backgroundColor: G }, { label: 'Retiré', data: wd.map(z => z.o), backgroundColor: R }]);
      barChart('bk-r2', hr.map((_, i) => i + ' h'), [{ label: 'Déposé', data: hr.map(z => z.i), backgroundColor: G }, { label: 'Retiré', data: hr.map(z => z.o), backgroundColor: R }]);
    }
    if (sec === 'richesse' && BK.pib.length) {
      const A = BK.pib, mkp = k => A.map(p => ({ x: p.t, y: p[k] }));
      timeChart('bk-w1', [{ label: 'Coûts de création', data: A.map(p => ({ x: p.t, y: 5120 + 64 * (p.villes || 0) })), borderColor: '#9a9a9a', backgroundColor: 'rgba(154,154,154,.55)', fill: 'origin' }, { label: 'Chunks', data: mkp('terres'), borderColor: '#8d7b5a', backgroundColor: 'rgba(141,123,90,.55)', fill: '-1' }, { label: 'Résidents', data: mkp('res'), borderColor: V, backgroundColor: 'rgba(130,100,196,.55)', fill: '-1' }, { label: 'Banques de villes', data: mkp('tbanks'), borderColor: B, backgroundColor: 'rgba(47,127,158,.55)', fill: '-1' }, { label: 'N-Bank', data: mkp('nbank'), borderColor: Y, backgroundColor: 'rgba(217,168,28,.7)', fill: '-1' }], { stack: true });
      timeChart('bk-w2', [{ label: 'Banques de villes', data: mkp('tbanks'), borderColor: B }]); timeChart('bk-w3', [{ label: 'Or des résidents', data: mkp('res'), borderColor: V }]);
      timeChart('bk-w4', [{ label: 'Chunks', data: mkp('unites'), borderColor: '#8d7b5a' }]); timeChart('bk-w5', [{ label: 'Résidents', data: mkp('hab'), borderColor: G }]); timeChart('bk-w6', [{ label: 'Villes', data: mkp('villes'), borderColor: B }]);
      timeChart('bk-w7', [{ label: 'Par habitant', data: A.map(p => ({ x: p.t, y: p.hab ? Math.round(p.pib / p.hab) : null })), borderColor: Y }]);
    }
  };

  /* ---------- Actions ---------- */
  const go = () => { H.render(); };
  Object.assign(ACT, {
    'bk-sec': el => { BU.sec = el.dataset.s; go(); },
    'bk-range': el => { BU.range = +el.dataset.v; go(); },
    'bk-bucket': el => { BU.bucket = el.dataset.b; go(); },
    'bk-js': el => { BU.js = el.dataset.v; go(); },
    'bk-cat': el => { BU.cat = el.dataset.v; go(); },
    'bk-op': el => { BU.op += +el.dataset.d; opsRows(); },
    'bk-code': () => { const v = ($('#bk-code') || {}).value || ''; if (!v.trim()) return; BK.code = v.trim(); BK.err = ''; try { localStorage.setItem(K.code, BK.code); } catch (_) { } H.toast('Code enregistré'); pullB(true).then(go); go(); },
    'bk-reset': () => { BK.code = ''; BK.tx = []; BK.so = []; BK.pib = []; BK.txN = BK.soN = 0; BK.pibOk = false; try { localStorage.removeItem(K.code); } catch (_) { } IDB.set('banque', null); go(); },
    'bk-now': () => { pullB().then(c => { H.toast(c ? 'Nouvelles données reçues' : BK.err || 'Déjà à jour'); go(); }); },
    'bk-force': () => { pullB(true).then(() => { H.toast('Tout rechargé'); go(); }); },
    'bk-who': (el, ev) => { if (ev && ev.preventDefault) ev.preventDefault(); const n = el.dataset.n.toLowerCase(), L = BK.tx.filter(x => who(x).toLowerCase() === n).slice().reverse(), i = L.filter(x => x.type === 'depot').reduce((s, x) => s + x.v, 0), o = L.filter(x => x.type === 'retrait').reduce((s, x) => s + x.v, 0);
      H.modal(`<h2>${e(el.dataset.n)}</h2><div class="grid g3 mt">${kpi('green', 'Déposé', gold(i), L.filter(x => x.type === 'depot').length + ' dépôts')}${kpi('orange', 'Retiré', gold(o), L.filter(x => x.type === 'retrait').length + ' retraits')}${kpi(i >= o ? 'green' : 'violet', 'Net pour la banque', sgn(i - o) + ' g', '')}</div><div class="scroll mt" style="max-height:340px;overflow:auto"><table class="tbl"><tbody>${L.slice(0, 80).map(x => `<tr><td>${H.dFmt(x.t)}</td><td class="num" style="color:${x.type === 'depot' ? G : R}">${x.type === 'depot' ? '+' : '−'}${fmt(x.v)} g</td><td>${e(x.motif)}</td></tr>`).join('')}</tbody></table></div><div class="dlg-foot"><button type="button" class="btn" data-act="close">Fermer</button></div>`, true); },
    'bk-nomo': () => { BU.sec = 'ops'; BU.nomo = true; BU.op = 0; go(); },
    'bk-mot': (el, ev) => { if (ev && ev.preventDefault) ev.preventDefault(); const x = BK.tx.find(t => t.id === el.dataset.id); if (!x) return;
      const freq = {}; BK.tx.forEach(t => { if (t.motif) freq[t.motif] = (freq[t.motif] || 0) + 1; }); const sug = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 30).map(a => a[0]);
      H.modal(`<h2>Motif de l'opération</h2><p class="muted">${x.type === 'depot' ? 'Dépôt' : 'Retrait'} de <b>${fmt(x.v)} g</b> par ${e(who(x))} · ${H.dFmt(x.t)}</p><label class="f">Pourquoi ?</label><input class="field" id="bk-mot" list="bk-mot-l" maxlength="200" placeholder="ex : commande de bois, claim Paris, remboursement…" value="${e(x.motif)}"><datalist id="bk-mot-l">${sug.map(s => `<option value="${e(s)}">`).join('')}</datalist><div class="dlg-foot"><button type="button" class="btn" data-act="close">Annuler</button><button type="button" class="btn primary" data-act="bk-mot-save" data-id="${e(x.id)}">Enregistrer</button></div>`);
      setTimeout(() => { const i = $('#bk-mot'); if (i) i.focus(); }, 50); },
    'bk-mot-save': async el => { const id = el.dataset.id, m = (($('#bk-mot') || {}).value || '').trim(); let who0 = ''; try { who0 = (JSON.parse(localStorage.getItem('shopsite_sync') || '{}').who) || ''; } catch (_) { }
      try { const r = await fetch(SYNC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ bank: true, bcode: BK.code, action: 'motif', id, motif: m, qui: who0 }) }); const j = await r.json();
        if (!j.ok) { H.toast(j.error === 'code' ? 'Code de la banque refusé' : 'Le script n\'a pas enregistré le motif (' + (j.error || '?') + ')'); return; } }
      catch (err) { H.toast('Le script Google ne répond pas, motif non enregistré'); return; }
      BK.mo[id] = m; applyMo(); persist(); H.closeModal(); H.toast('Motif enregistré'); go(); },
    'bk-csv': () => { const q = c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; H.download('banque-operations.csv', 'date,type,montant,joueur,auteur,motif,solde_apres,source\n' + opsList().reverse().map(x => [x.d, x.type, x.v, x.who, x.auth, x.motif, x.bal == null ? '' : x.bal, x.src].map(q).join(',')).join('\n'), 'text/csv'); }
  });

  /* ---------- Rafraîchissement automatique ---------- */
  H.onBoot(async () => {
    await loadLocal(); if (BK.code) pullB().then(() => { if (H.cur() === 'banque') H.softRender(); });
    setInterval(() => { if (H.cur() === 'banque' && !document.hidden && BK.code) pullB().then(c => { if (c) H.softRender(); else if (!BK.ok && H.cur() === 'banque') H.softRender(); }); }, 10 * 1000);
  });
  TITLES.banque = ['Banque de France', 'L\'or de la banque de la nation, en temps réel'];
};
