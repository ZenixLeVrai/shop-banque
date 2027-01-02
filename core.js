/* Moteur du site : lecture des logs, calcul du stock, statistiques.
   Aucune dépendance au navigateur : on peut le tester seul avec Node. */
(function (root) {
  'use strict';
  const DUB = 54;            // 1 double coffre = 54 stacks
  const DAY = 86400000;

  /* ---------- Taille des piles (devinée à partir du nom, modifiable bloc par bloc) ---------- */
  const ONE = /(pickaxe|sword|\baxe\b|shovel|\bhoe\b|helmet|chestplate|leggings|boots|turtle shell|^cake$|^mace$|trident|wolf armor|horse armor|elytra|totem|saddle|\bboat\b|\braft\b|minecart|shulker box|bucket of|potion|\bbed$|^bow$|crossbow|shield|fishing rod|on a stick|flint and steel|shears|spyglass|^brush$|bundle|music disc|banner pattern|enchanted book|written book|writable book|goat horn|stew|soup|water bucket|lava bucket|milk bucket|powder snow bucket)/i;
  const SIXTEEN = /(^egg$|blue egg|brown egg|ender pearl|snowball|sign$|banner$|armor stand|honey bottle|^bucket$)/i;
  function autoStack(name) { return ONE.test(name) ? 1 : SIXTEEN.test(name) ? 16 : 64; }

  /* ---------- Lecture du CSV ---------- */
  function num(s) {
    if (typeof s === 'number') return isFinite(s) ? s : 0;
    const t = String(s == null ? '' : s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
    const n = Number(t);
    return isFinite(n) ? n : 0;
  }
  /* Les dates du Sheet sont à l'heure de Paris (écrites par le script Python) : on les lit comme telles, quel que soit le fuseau de l'appareil */
  const dstCache = {};
  function lastSunday(y, m) { const d = new Date(Date.UTC(y, m + 1, 0)); return d.getUTCDate() - d.getUTCDay(); }
  function dstRange(y) { return dstCache[y] || (dstCache[y] = [Date.UTC(y, 2, lastSunday(y, 2), 1), Date.UTC(y, 9, lastSunday(y, 9), 1)]); }
  function parisToEpoch(y, mo, d, h, mi, sec) {
    const u1 = Date.UTC(y, mo, d, h, mi, sec) - 3600000, rg = dstRange(y);
    return (u1 >= rg[0] && u1 < rg[1]) ? u1 - 3600000 : u1;
  }
  function parseDate(s) {
    s = String(s || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (m) return parisToEpoch(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) { let d = +m[1], mo = +m[2]; if (mo > 12 && d <= 12) { const x = d; d = mo; mo = x; } /* mm/dd/yyyy (Sheet en anglais) */
      return parisToEpoch(+m[3], mo - 1, d, +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); }
    const t = Date.parse(s);
    return isNaN(t) ? 0 : t;
  }
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const nl = text.indexOf('\n');
    const head = text.slice(0, nl < 0 ? text.length : nl);
    const c = head.split(',').length, s = head.split(';').length, t = head.split('\t').length;
    const delim = s > c && s >= t ? ';' : t > c ? '\t' : ',';
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0, n = text.length; i < n; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  /* Une ligne de log devient : {id, t (ms), ty 'A'|'V', b (bloc), q (quantité), p (joueur), pu, g (or)} */
  function parseLogs(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return { logs: [], skipped: 0, error: 'Le fichier est vide.' };
    const h = rows[0].map(x => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    const ix = k => h.indexOf(k);
    const iId = ix('id'), iD = ix('date'), iT = ix('type'), iB = ix('bloc'), iQ = ix('quantite'),
      iP = ix('joueur'), iPu = ix('prix_unitaire'), iTo = ix('total'), iV = ix('ville'), iL = ix('position'), iO = ix('proprio');
    if (iD < 0 || iT < 0 || iB < 0 || iQ < 0)
      return { logs: [], skipped: 0, error: 'Colonnes introuvables. Il faut : id, date, type, bloc, quantite, joueur, prix_unitaire, total (l\'onglet « Logs » du Google Sheet).' };
    const seen = new Set(), logs = []; let skipped = 0;
    for (let r = 1; r < rows.length; r++) {
      const c = rows[r];
      if (c.length < 4) continue;
      const t0 = (c[iT] || '').trim().toLowerCase();
      const ty = t0.startsWith('a') ? 'A' : t0.startsWith('v') ? 'V' : null;
      const t = parseDate(c[iD]), b = (c[iB] || '').trim(), q = num(c[iQ]);
      if (!ty || !t || !b || !(q > 0)) { skipped++; continue; }
      const id = iId >= 0 ? String(c[iId] || '').trim() : '';
      if (id) { if (seen.has(id)) { skipped++; continue; } seen.add(id); }
      const pu = iPu >= 0 ? num(c[iPu]) : 0, to = iTo >= 0 ? num(c[iTo]) : 0;
      const lg = { id, t, ty, b, q, p: iP >= 0 ? (c[iP] || '').trim() : '', pu, g: pu > 0 ? q * pu : to };
      if (iV >= 0 && (c[iV] || '').trim()) lg.v = c[iV].trim();
      if (iL >= 0 && (c[iL] || '').trim()) lg.s = c[iL].trim();
      if (iO >= 0 && (c[iO] || '').trim()) lg.o = c[iO].trim();
      logs.push(lg);
    }
    logs.sort((a, b) => a.t - b.t);
    return { logs, skipped, raw: rows.slice(1).filter(c => c.some(x => String(x).trim() !== '')).length };
  }
  /* « HeadDatabase's Head » regroupe en réalité 3 items du serveur (têtes de joueurs) : on les distingue au prix unitaire,
     modifiable dans les Réglages. Un prix inconnu laisse la ligne sous son nom d'origine. */
  const HEAD_RE = /^headdatabase(\W?s)? head$/i;
  const HEAD_NAMES = { gold: 'Gold Crate', bruh: 'Bruh Box', mystery: 'Mystery Crate' };
  const HEAD_DEF = { gold: [5, 4.67], bruh: [16, 20], mystery: [26, 31] };
  function headsOf(S) { const h = (S && S.settings && S.settings.heads) || {}, o = {}; for (const k in HEAD_DEF) o[k] = Array.isArray(h[k]) ? h[k] : HEAD_DEF[k]; o.on = !(S && S.settings && S.settings.headSplit === false); return o; }
  function headKey(u, heads) { if (!(u > 0)) return null; for (const k in HEAD_NAMES) for (const p of heads[k] || []) if (Math.abs(u - p) <= Math.max(0.05, p * 0.01)) return k; return null; }
  function splitHead(name, pu, q, g, heads) {
    if (!HEAD_RE.test(name) || (heads && heads.on === false)) return name;
    const k = headKey(pu > 0 ? pu : (q > 0 ? g / q : 0), heads || HEAD_DEF);
    return k ? HEAD_NAMES[k] : name;
  }
  const isHeadName = n => HEAD_RE.test(n);
  function groupByBlock(logs) {
    const m = new Map();
    for (const l of logs) { let a = m.get(l.b); if (!a) m.set(l.b, a = []); a.push(l); }
    return m;
  }

  /* ---------- Stock d'un bloc ---------- */
  function stackSizeOf(name, cfg) { return Math.max(1, Number(cfg && cfg.stack) || autoStack(name)); }

  function autoThreshold(blockLogs, stack, S, lastT) {
    const from = lastT - 30 * DAY; let q = 0;
    for (const l of blockLogs) if (l.ty === 'V' && l.t > from) q += l.q;
    let v = q / 30 / stack * (S.coverDays || 5);
    v = v < 10 ? Math.round(v) : Math.round(v / 5) * 5;
    return Math.max(2, Math.min(60, v));
  }
  function has(v) { return v !== undefined && v !== null && v !== '' && isFinite(Number(v)); }

  /* stock = comptage + achats des joueurs + réappros − ventes (tout ce qui est arrivé APRÈS la date du comptage) */
  function computeBlock(name, cfg, blockLogs, refills, S, lastT, live) {
    cfg = cfg || {}; blockLogs = blockLogs || []; refills = refills || [];
    const stack = stackSizeOf(name, cfg);
    const L = live && isFinite(live.units) ? live : null;   // stock réel lu par l'API (somme des shops qui vendent ce bloc)
    const maxUnits = S.maxStacks * stack * (L && L.n > 1 ? L.n : 1);
    const hasCount = L ? true : has(cfg.count);
    const countT = L ? L.t * 1000 : Number(cfg.countT) || 0;
    const manual = has(cfg.threshold);
    const thrStacks = manual ? Number(cfg.threshold) : autoThreshold(blockLogs, stack, S, lastT);
    const thrUnits = thrStacks * stack;
    let buys = 0, sales = 0, ref = 0, sales30 = 0;
    for (const l of blockLogs) if (l.ty === 'V' && l.t > lastT - 30 * DAY) sales30 += l.q;
    if (hasCount && countT && !L) {
      for (const l of blockLogs) { if (l.t <= countT) continue; if (l.ty === 'A') buys += l.q; else sales += l.q; }
      for (const r of refills) if (r.t > countT) ref += r.q;
    }
    const r = { name, stack, maxUnits, thrStacks, thrUnits, thrAuto: !manual, hasCount, countT, buys, sales, ref,
      sales30, perDay: sales30 / 30, live: L ? L.t * 1000 : 0, liveShops: L ? L.n : 0, stock: null, stacks: null, dubs: null, fill: null, daysLeft: null,
      status: 'todo', toOrderUnits: 0, toOrderStacks: 0, toOrderDubs: 0 };
    if (!hasCount) return r;
    if (!countT) { r.status = 'nodate'; return r; }
    r.stock = L ? L.units : Number(cfg.count) + buys + ref - sales;
    r.stacks = r.stock / stack; r.dubs = r.stacks / DUB; r.fill = r.stock / maxUnits;
    if (r.perDay > 0 && r.stock > 0) r.daysLeft = r.stock / r.perDay;
    if (r.stock < 0 || r.stock > maxUnits) r.status = 'recount';
    else if (r.stock <= thrUnits) r.status = 'order';
    else if (r.stock <= thrUnits * 1.3) r.status = 'watch';
    else r.status = 'ok';
    if (r.status === 'order' || r.status === 'watch') {
      r.toOrderUnits = Math.max(0, Math.round(maxUnits - r.stock));
      r.toOrderStacks = Math.ceil(r.toOrderUnits / stack);
      r.toOrderDubs = r.toOrderStacks / DUB;
    }
    return r;
  }

  /* ---------- Statistiques ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dayKey(t) { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }

  function analyze(logs) {
    const A = { n: logs.length, sales: 0, buys: 0, nSales: 0, nBuys: 0, days: new Map(),
      hours: Array.from({ length: 24 }, () => ({ a: 0, v: 0, n: 0 })),
      wd: Array.from({ length: 7 }, () => ({ a: 0, v: 0, n: 0 })),
      heat: Array.from({ length: 7 }, () => new Array(24).fill(0)),
      blocks: new Map(), players: new Map(), first: 0, last: 0 };
    for (const l of logs) {
      const d = new Date(l.t), k = dayKey(l.t), h = d.getHours(), w = (d.getDay() + 6) % 7;
      const isV = l.ty === 'V';
      if (isV) { A.sales += l.g; A.nSales++; } else { A.buys += l.g; A.nBuys++; }
      let D = A.days.get(k); if (!D) A.days.set(k, D = { k, t: l.t, a: 0, v: 0, n: 0, na: 0, nv: 0, who: new Set() });
      D.n++; D.who.add(l.p); if (isV) { D.v += l.g; D.nv++; } else { D.a += l.g; D.na++; }
      const H = A.hours[h], W = A.wd[w];
      H.n++; W.n++; if (isV) { H.v += l.g; W.v += l.g; } else { H.a += l.g; W.a += l.g; }
      A.heat[w][h]++;
      let B = A.blocks.get(l.b); if (!B) A.blocks.set(l.b, B = { name: l.b, n: 0, a: 0, v: 0, qa: 0, qv: 0 });
      B.n++; if (isV) { B.v += l.g; B.qv += l.q; } else { B.a += l.g; B.qa += l.q; }
      if (l.p) {
        let P = A.players.get(l.p); if (!P) A.players.set(l.p, P = { name: l.p, n: 0, a: 0, v: 0, first: l.t, last: l.t });
        P.n++; if (isV) P.v += l.g; else P.a += l.g; if (l.t < P.first) P.first = l.t; if (l.t > P.last) P.last = l.t;
      }
      if (!A.first || l.t < A.first) A.first = l.t;
      if (l.t > A.last) A.last = l.t;
    }
    A.dayList = Array.from(A.days.values()).sort((a, b) => a.t - b.t);
    return A;
  }
  /* Regroupe la liste des jours par semaine (lundi) ou par mois */
  function bucketDays(dayList, mode) {
    const m = new Map();
    for (const D of dayList) {
      let key, label;
      if (mode === 'month') { const d = new Date(D.t); key = d.getFullYear() + '-' + pad(d.getMonth() + 1); label = key; }
      else { const w = weekStart(D.t); key = dayKey(w.getTime()); label = pad(w.getDate()) + '/' + pad(w.getMonth() + 1); }
      let B = m.get(key); if (!B) m.set(key, B = { key, label, a: 0, v: 0, n: 0 });
      B.a += D.a; B.v += D.v; B.n += D.n;
    }
    return Array.from(m.values()).sort((a, b) => a.key < b.key ? -1 : 1);
  }
  /* Première apparition de chaque joueur dans tout l'historique */
  function firstSeen(logs) {
    const m = new Map();
    for (const l of logs) if (l.p && !m.has(l.p)) m.set(l.p, l.t);
    return m;
  }


  /* ---------- Types de blocs (classés automatiquement par le nom, modifiables ensuite) ---------- */
  const CATS = [
    { id: 'bois', label: 'Bois', emoji: '🪵' }, { id: 'pierre', label: 'Pierre & briques', emoji: '🪨' }, { id: 'terre', label: 'Terre & sable', emoji: '🟫' },
    { id: 'terracotta', label: 'Terracotta', emoji: '🧱' }, { id: 'beton', label: 'Béton', emoji: '⬜' }, { id: 'laine', label: 'Laine', emoji: '🧶' },
    { id: 'bougies', label: 'Bougies', emoji: '🕯️' }, { id: 'verre', label: 'Verre', emoji: '🔷' }, { id: 'teintures', label: 'Teintures', emoji: '🎨' },
    { id: 'feuilles', label: 'Feuilles', emoji: '🍃' }, { id: 'plantes', label: 'Plantes & fleurs', emoji: '🌸' }, { id: 'nourriture', label: 'Nourriture', emoji: '🍞' },
    { id: 'drops', label: 'Drops & objets', emoji: '🦴' }, { id: 'ocean', label: 'Océan & glace', emoji: '🌊' }, { id: 'redstone', label: 'Redstone & rails', emoji: '🔴' },
    { id: 'utilitaires', label: 'Blocs utilitaires', emoji: '🛠️' }, { id: 'minerais', label: 'Minerais & métaux', emoji: '💎' }, { id: 'nether', label: 'Nether', emoji: '🔥' },
    { id: 'end', label: 'End', emoji: '🌌' }, { id: 'lumiere', label: 'Lumière', emoji: '💡' }, { id: 'equipement', label: 'Équipement & trims', emoji: '⚔️' },
    { id: 'serveur', label: 'Items du serveur', emoji: '🎁' }, { id: 'divers', label: 'Divers', emoji: '📦' }
  ];
  const CAT_RULES = [
    ['serveur', /^(bruh box|gold crate|mystery crate)$/],
    ['equipement', /armor trim|^mace$|trident|netherite upgrade/],
    ['nourriture', /^(egg|blue egg|brown egg|sniffer egg)$/],
    ['ocean', /^(wolf armor|armadillo scute)$/],
    ['feuilles', /leaves/],
    ['bois', /(^| )(log|wood|planks)$|(^| )(crimson|warped) (stem|hyphae)$|^stripped .* (stem|hyphae)$|^block of (stripped )?bamboo$|^bamboo (mosaic|planks)$/],
    ['nourriture', /^(apple|baked potato|beetroot|bread|cake|carrot|cookie|golden apple|golden carrot|glistering melon slice|melon|melon slice|potato|pumpkin|pumpkin pie|steak|wheat|hay bale|dried kelp)$|^cooked /],
    ['plantes', /sapling|propagule|seeds$|pitcher|tulip$|dried kelp block|^(allium|azalea|azure bluet|blue orchid|cactus|cornflower|dandelion|lilac|peony|poppy|rose bush|sunflower|wither rose|oxeye daisy|bamboo|sugar cane|flowering azalea|sweet berries|glow berries|kelp|mushroom stem|moss block|pale moss block)$/],
    ['verre', /glass/], ['beton', /concrete/], ['terracotta', /terracotta/], ['laine', /wool|carpet/], ['bougies', /candle/], ['teintures', /(^| )dye$/],
    ['ocean', /prismarine|coral|sponge|sea pickle|conduit|heart of the sea|nautilus|turtle (scute|shell|egg)|tropical fish|pufferfish|(^| )ice$|snow block|bucket of tadpole/],
    ['lumiere', /glowstone|lantern|redstone lamp|(^| )lamp$|^(torch|soul torch|copper torch|shroomlight|end rod)$|froglight/],
    ['utilitaires', /^(anvil|barrel|blast furnace|furnace|smoker|brewing stand|cartography table|cauldron|composter|enchanting table|grindstone|lectern|loom|smithing table|stonecutter|bookshelf|item frame|glow item frame|ender chest)$/],
    ['redstone', /rail$|^(observer|piston|sticky piston|dispenser|dropper|hopper|daylight detector|redstone comparator|redstone repeater|redstone torch|tripwire hook|crafter|slime block|target)$/],
    ['minerais', /^block of (iron|gold|copper|diamond|lapis lazuli|redstone|coal|amethyst|quartz|netherite)$|emerald|^lapis lazuli$|netherite (ingot|scrap)|ancient debris|amethyst|quartz|copper$|^waxed/],
    ['nether', /netherrack|nether bricks|magma|nether wart|warped wart|nylium|blaze rod|soul sand|soul soil/],
    ['end', /end stone|purpur|ender|chorus/],
    ['terre', /^(dirt|coarse dirt|rooted dirt|grass block|gravel|sand|red sand|clay|mud|packed mud|podzol|mycelium)$|sandstone/],
    ['pierre', /stone|cobble|deepslate|andesite|diorite|granite|tuff|calcite|basalt|blackstone|bricks|obsidian|dripstone|resin/],
    ['drops', /scute|bone block|feather|spider eye|ink sac|leather|honeycomb|egg$|name tag|paper|^book$|^map$|^empty map$/]
  ];
  function catOf(name) { const n = String(name).toLowerCase(); for (const [id, re] of CAT_RULES) if (re.test(n)) return id; return 'divers'; }

  /* Classement d'un event : acheteur = joueur qui achète au shop (log « Vente »), vendeur = joueur qui vend au shop (log « Achat ») */
  function eventRanking(logs, ev) {
    const ex = new Set((ev.excl || []).map(s => s.toLowerCase())), B = new Map(), Sx = new Map(), all = new Set(); let tx = 0, gold = 0;
    for (const l of logs) {
      if (l.t < ev.start || l.t > ev.end || !l.p || ex.has(l.p.toLowerCase())) continue;
      const m = l.ty === 'V' ? B : Sx; let r = m.get(l.p); if (!r) m.set(l.p, r = { name: l.p, g: 0, q: 0, n: 0 });
      r.g += l.g; r.q += l.q; r.n++; all.add(l.p); tx++; gold += l.g;
    }
    const key = ev.metric === 'qty' ? 'q' : ev.metric === 'tx' ? 'n' : 'g';
    const sort = m => Array.from(m.values()).sort((a, b) => b[key] - a[key] || b.g - a.g || b.n - a.n || a.name.localeCompare(b.name));
    return { buyers: sort(B), sellers: sort(Sx), players: all.size, tx, gold, key };
  }

  /* ---------- Partage : l'état (comptages, réappros, commandes) se reconstruit à partir d'un journal d'événements ---------- */
  function reduceEvents(events) {
    const ev = events.slice().sort((a, b) => (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const R = { settings: {}, blocks: Object.create(null), extra: [], refills: [], orders: [], events: [], aliases: Object.create(null) };
    const cst = v => (v == null || v === '' || isNaN(Number(v))) ? null : Math.max(0, Number(v));
    const ord = id => R.orders.find(x => x.id === id);
    for (const e of ev) {
      const d = e.d || {}, who = e.who || '';
      switch (e.type) {
        case 'block': { if (typeof d.n !== 'string' || !d.n) break; const b = R.blocks[d.n] = R.blocks[d.n] || {};
          for (const k of ['count', 'countT', 'threshold', 'stack', 'lot', 'bp', 'bs', 'bx']) if (k in d) { if (d[k] === null) delete b[k]; else { const v = Number(d[k]); if (isFinite(v) && v >= (k === 'stack' || k === 'lot' ? 1 : 0)) b[k] = v; } }
          if ('thu' in d) { if (d.thu === 'lot') b.thu = 'lot'; else delete b.thu; }
          if ('cat' in d) { if (d.cat === null) delete b.cat; else if (CATS.some(c => c.id === d.cat)) b.cat = d.cat; } break; }
        case 'refill': if (d.id && typeof d.bloc === 'string' && d.bloc && Number(d.q) > 0 && !R.refills.some(r => r.id === d.id)) R.refills.push({ id: d.id, t: d.t || e.ts, bloc: d.bloc, q: Number(d.q), note: d.note || '', cost: cst(d.cost), who }); break;
        case 'refill_del': { const i = R.refills.findIndex(r => r.id === d.id); if (i >= 0) { const r = R.refills[i]; R.refills.splice(i, 1); if (r.orderId) { const o = ord(r.orderId); if (o) o.rt = 0; } } break; }
        case 'order': if (d.id && typeof d.bloc === 'string' && d.bloc && Number(d.q) > 0 && !ord(d.id)) R.orders.push({ id: d.id, t: d.t || e.ts, bloc: d.bloc, q: Number(d.q), fo: d.fo || '', note: d.note || '', cost: cst(d.cost), rt: 0, who }); break;
        case 'order_recv': { const o = ord(d.id); if (o && !o.rt) { o.rt = d.rt || e.ts; o.rwho = who; if (d.cost != null) o.cost = cst(d.cost); R.refills.push({ id: d.rid, t: o.rt, bloc: o.bloc, q: o.q, note: 'Commande reçue' + (o.fo ? ' (' + o.fo + ')' : ''), cost: o.cost, orderId: o.id, who }); } break; }
        case 'order_undo': { const o = ord(d.id); if (o) { o.rt = 0; R.refills = R.refills.filter(r => r.orderId !== o.id); } break; }
        case 'order_del': R.orders = R.orders.filter(x => x.id !== d.id); R.refills = R.refills.filter(r => r.orderId !== d.id); break;
        case 'cost': { const v = cst(d.cost), r = R.refills.find(x => x.id === d.id), o = ord(r && r.orderId ? r.orderId : d.id); if (r) r.cost = v; if (o) { o.cost = v; R.refills.forEach(x => { if (x.orderId === o.id) x.cost = v; }); } break; }
        case 'event': { const st = Number(d.start), en = Number(d.end); if (!d.id || typeof d.id !== 'string' || !(st > 0) || !(en > st)) break;
          const pr = a => Array.from({ length: 3 }, (_, i) => (a && typeof a[i] === 'string' ? a[i] : '').slice(0, 80));
          const x = { id: d.id, name: String(d.name || 'Event').slice(0, 60), start: st, end: en, metric: ['gold', 'qty', 'tx'].includes(d.metric) ? d.metric : 'gold',
            prizes: { b: pr(d.prizes && d.prizes.b), s: pr(d.prizes && d.prizes.s) }, excl: (Array.isArray(d.excl) ? d.excl : []).filter(v => typeof v === 'string' && v).map(v => v.slice(0, 40)).slice(0, 40), who };
          const i = R.events.findIndex(y => y.id === x.id); if (i >= 0) R.events[i] = x; else R.events.push(x); break; }
        case 'alias': { const f = String(d.from || '').trim(), t = String(d.to || '').trim(); if (f && t && f.length <= 40 && t.length <= 40 && f.toLowerCase() !== t.toLowerCase()) R.aliases[f.toLowerCase()] = t; break; }
        case 'alias_del': delete R.aliases[String(d.from || '').toLowerCase()]; break;
        case 'event_del': R.events = R.events.filter(y => y.id !== d.id); break;
        case 'extra': if (typeof d.n === 'string' && d.n && d.n.length < 100 && !R.extra.includes(d.n)) R.extra.push(d.n); break;
        case 'settings': { if (Array.isArray(d.catOrder)) R.settings.catOrder = d.catOrder.filter(x => typeof x === 'string').slice(0, 40);
          const ms = Number(d.maxStacks); if (ms >= 1 && ms <= 1000) R.settings.maxStacks = Math.round(ms);
          if (typeof d.headSplit === 'boolean') R.settings.headSplit = d.headSplit;
          if (typeof d.live === 'boolean') R.settings.live = d.live;
          if (Array.isArray(d.liveOwners)) R.settings.liveOwners = d.liveOwners.map(x => String(x).trim().slice(0, 32)).filter(Boolean).slice(0, 10);
          if (d.heads && typeof d.heads === 'object') { const H = {}; for (const k of ['gold', 'bruh', 'mystery']) H[k] = (Array.isArray(d.heads[k]) ? d.heads[k] : []).map(Number).filter(v => isFinite(v) && v > 0 && v < 1e6).slice(0, 12); R.settings.heads = H; }
          const cd = Number(d.coverDays); if (cd >= 1 && cd <= 365) R.settings.coverDays = Math.round(cd); break; }
      }
    }
    return R;
  }

  root.Core = { DUB, DAY, autoStack, num, parseDate, parseCSV, parseLogs, groupByBlock, stackSizeOf,
    autoThreshold, computeBlock, reduceEvents, eventRanking, CATS, catOf, splitHead, isHeadName, headsOf, HEAD_NAMES, HEAD_DEF, analyze, bucketDays, dayKey, weekStart, firstSeen };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Core;
})(typeof window !== 'undefined' ? window : globalThis);
