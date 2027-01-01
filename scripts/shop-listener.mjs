// Écoute en continu les ventes/achats des shops (flux SSE de l'API EarthMC) et les envoie au script Google,
// qui les range dans l'onglet « Logs ». Tourne sur GitHub Actions (voir .github/workflows/shop-listener.yml).
// Secrets attendus (jamais dans le code) : EMC_KEY, SHOP_HOOK_URL, SHOP_TOKEN
const KEY = process.env.EMC_KEY, HOOK = process.env.SHOP_HOOK_URL, TOKEN = process.env.SHOP_TOKEN;
const RUN_MS = (Number(process.env.RUN_MINUTES) || 50) * 60000;
const EVENTS = (process.env.LISTEN || 'ShopSoldItem,ShopBoughtItem');
const RUN = process.env.GITHUB_RUN_ID || ('local-' + Date.now());
if (!KEY || !HOOK || !TOKEN) { console.log('Secrets GitHub manquants (EMC_KEY, SHOP_HOOK_URL, SHOP_TOKEN) : rien à faire pour l\'instant.'); process.exit(0); }

const END = Date.now() + RUN_MS;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let queue = [], seen = new Map(), lastData = Date.now(), total = 0, flushing = false, lastBeat = 0, beatOk = false;

function normalise(type, d) {
  const s = d && d.shop; if (!s) return null;
  const sold = /sold/i.test(type) || (!/bought/i.test(type) && d.buyer != null);
  const player = sold ? d.buyer : d.seller;
  const t = Number(d.timestamp) || Math.floor(Date.now() / 1000);
  const loc = s.location || {};
  const base = t + '-' + (sold ? 'V' : 'A') + '-' + [loc.x, loc.y, loc.z].join(',') + '-' + String(player || '').toLowerCase();
  const n = (seen.get(base) || 0) + 1; seen.set(base, n);   // deux ventes identiques la même seconde restent distinctes (et identiques d'un écouteur à l'autre)
  if (seen.size > 5000) seen.clear();
  return { k: base + '#' + n, sold, t, player: player || '', item: s.item || '', item_name: s.item_name || '', price: Number(s.price), amount: Number(s.amount), stock: s.stock, town: s.town && s.town.name || '', raw: d, x: loc.x, y: loc.y, z: loc.z, world: loc.world || '' };
}

async function post(events, beat) {
  const res = await fetch(HOOK, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ shops: true, token: TOKEN, run: RUN, events, beat: !!beat }), redirect: 'follow' });
  const txt = await res.text(); let j = {}; try { j = JSON.parse(txt); } catch (_) { }
  if (!res.ok || j.ok !== true) throw new Error('Script Google : HTTP ' + res.status + ' ' + (j.error ? 'réponse « ' + j.error + ' »' + (j.error === 'token' ? ' (le SHOP_TOKEN GitHub et celui du script sont différents)' : '') : 'réponse inattendue (le script n\'est pas redéployé ou Shops.gs manque) : ' + txt.replace(/\s+/g, ' ').slice(0, 160)));
  return j;
}
async function flush(beat) {
  if (flushing) return; flushing = true;
  try {
    const lot = queue.slice(0, 200);
    if (lot.length || beat) { const j = await post(lot, beat); if (beat && !beatOk) { beatOk = true; console.log(new Date().toISOString(), 'script Google joignable, écoute active'); } queue = queue.slice(lot.length); if (lot.length) console.log(new Date().toISOString(), 'envoyé', lot.length, 'événement(s), ajoutés :', j.added); }
  } catch (err) { console.error(new Date().toISOString(), String(err.message || err), '(on réessaie)'); }
  finally { flushing = false; }
}

async function listen() {
  const ctl = new AbortController(); const watchdog = setInterval(() => { if (Date.now() - lastData > 180000) { console.log('Silence depuis 3 min, on se reconnecte'); ctl.abort(); } }, 15000);
  try {
    const res = await fetch((process.env.API_BASE || 'https://api.earthmc.net') + '/v4/events?listen=' + EVENTS, { headers: { Authorization: 'Bearer ' + KEY, Accept: 'text/event-stream' }, signal: ctl.signal });
    if (!res.ok) { const b = await res.text(); throw new Error('Flux SSE : HTTP ' + res.status + ' ' + b.slice(0, 150)); }
    console.log(new Date().toISOString(), 'connecté au flux', EVENTS); lastData = Date.now();
    const dec = new TextDecoder(); let buf = '', ev = 'message', data = [];
    for await (const chunk of res.body) {
      if (Date.now() > END) break;
      lastData = Date.now(); buf += dec.decode(chunk, { stream: true });
      let i; while ((i = buf.search(/\r?\n/)) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + (buf[i] === '\r' ? 2 : 1));
        if (line === '') {
          if (data.length) { try { const d = JSON.parse(data.join('\n')); const o = normalise(ev, d); if (o) { queue.push(o); total++; } } catch (_) { } }
          ev = 'message'; data = [];
        } else if (line.startsWith(':')) { /* commentaire / keep-alive */ }
        else if (line.startsWith('event:')) ev = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (queue.length >= 20) flush();
    }
  } finally { clearInterval(watchdog); ctl.abort(); }
}

const timer = setInterval(() => { flush(Date.now() - lastBeat > 290000 && (lastBeat = Date.now())); }, 4000);
let wait = 2000;
(async () => {
  while (Date.now() < END) {
    try { await listen(); wait = 2000; } catch (err) { if (Date.now() < END) console.error(new Date().toISOString(), String(err.message || err)); wait = Math.min(wait * 2, 60000); }
    if (Date.now() < END) await sleep(wait);
  }
  for (let i = 0; i < 5 && queue.length; i++) { await flush(); await sleep(2000); }
  clearInterval(timer); console.log('Fin de la session d\'écoute :', total, 'événement(s) reçus'); process.exit(0);
})();
