// One request handler for the Electron app (custom protocol) and the dev server.
// Routes: static files, /tiles/<source>/z/x/y (disk cache, works offline), /api/settings, /api/live, /api/gps (event stream),
// /api/offline (pre-download tiles), /api/status.
import { readFile, writeFile, mkdir, stat, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { createHash } from 'node:crypto';
import { GpsHub } from './gps.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.geojson': 'application/json', '.map': 'application/json', '.woff2': 'font/woff2' };
export const SOURCES = {
  // Elevation, Mapzen/Tilezen Terrarium encoding, public dataset on AWS
  terrain: { url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', ext: 'png', max: 14 },
  // Sentinel-2 cloudless 2016 by EOX IT Services GmbH, CC BY 4.0 (contains modified Copernicus Sentinel data 2016)
  satellite: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', ext: 'jpg', max: 14 },
};
// Satellite imagery providers. Sentinel-2 is free (10 m). The others are high resolution and need the provider's
// permission: Bhuvan (NRSC/ISRO) imagery is for viewing only unless NRSC authorises otherwise in writing, and the
// authorised service address, layer and key come with that authorisation.
// URL placeholders: {z} {x} {y}, {bbox} (EPSG:3857 metres, for WMS), {layer}, {key}.
export const IMAGERY = {
  sentinel: { name: 'Sentinel-2 cloudless · 10 m · free', url: SOURCES.satellite.url, max: 14, ext: 'jpg', attribution: 'Imagery: Sentinel-2 cloudless 2016 by EOX IT Services GmbH (modified Copernicus Sentinel data)' },
  bhuvan: { name: 'ISRO Bhuvan (NRSC) · high resolution · needs NRSC authorisation', max: 18, ext: 'jpg', attribution: 'Imagery: NRSC, ISRO/DOS (Bhuvan)',
    url: 'https://bhuvan-ras2.nrsc.gov.in/bhuvan/gwc/service/wms?service=WMS&version=1.1.1&request=GetMap&layers={layer}&styles=&format=image/jpeg&srs=EPSG:3857&bbox={bbox}&width=256&height=256' },
  custom: { name: 'Other licensed provider (XYZ or WMS)', url: '', max: 19, ext: 'jpg', attribution: '' },
};
// Providers answer areas they have no imagery for with a placeholder ("data not available") and a success code.
// The same bytes for two different tiles means a placeholder: remember its fingerprint and treat it as missing.
const seen = new Map(), placeholders = new Set();
const isPlaceholder = (b, file) => { const h = createHash('sha1').update(b).digest('hex'); if (placeholders.has(h)) return true;
  const first = seen.get(h); if (first && first !== file) { placeholders.add(h); unlink(first).catch(() => {}); return true; } // drop the copy cached before we knew
  if (seen.size > 5000) seen.clear(); seen.set(h, file); return false; };
const bbox3857 = (z, x, y) => { const s = 20037508.342789244, w = 2 * s / 2 ** z; return [-s + x * w, s - (y + 1) * w, -s + (x + 1) * w, s - y * w].map(v => v.toFixed(2)).join(','); };

export function createServer({ root, pack, data }) {
  const tilesDir = join(data, 'tiles'), settingsFile = join(data, 'settings.json');
  let settings = { offline: false, liveKey: '', imagery: { provider: 'sentinel', url: '', layer: '', key: '', keyHeader: '', max: 0, attribution: '' }, livePlan: 500, usage: { month: '', n: 0 }, gps: { kind: 'none', host: '192.168.43.1', port: 50000, udpPort: 10110 } };
  const ready = (async () => { await mkdir(tilesDir, { recursive: true }); try { settings = { ...settings, ...JSON.parse(await readFile(settingsFile, 'utf8')) }; } catch {} })();
  const gps = new GpsHub(); ready.then(() => gps.configure(settings.gps));
  const job = { running: false, done: 0, total: 0, failed: 0, bytes: 0 };
  const saveUsage = () => writeFile(settingsFile, JSON.stringify(settings, null, 1)).catch(() => {});
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

  // the imagery provider in use, with the user's overrides (endpoint, layer, key) on top of its defaults
  const imagery = () => { const im = settings.imagery || {}, P = IMAGERY[im.provider] || IMAGERY.sentinel;
    return { id: IMAGERY[im.provider] ? im.provider : 'sentinel', url: im.url || P.url, layer: im.layer || '', key: im.key || '', keyHeader: im.keyHeader || '', max: +im.max || P.max, ext: P.ext, attribution: im.attribution || P.attribution, name: P.name }; };
  const tileUrl = (tpl, z, x, y, im) => tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y).replace('{bbox}', bbox3857(z, x, y)).replace('{layer}', encodeURIComponent(im?.layer || '')).replace('{key}', encodeURIComponent(im?.key || ''));
  async function tile(src, z, x, y) {
    const im = src === 'satellite' ? imagery() : null;
    const S = im ? { url: im.url, ext: im.ext, max: im.max } : SOURCES[src]; if (!S || !S.url || z > S.max) return null;
    const dir = im && im.id !== 'sentinel' ? `satellite-${im.id}` : src;        // each provider keeps its own cache
    const f = join(tilesDir, dir, String(z), String(x), `${y}.${S.ext}`);
    try { return await readFile(f); } catch {}
    if (settings.offline) return null;
    // retry once; never wait more than 20 s for a tile
    let b = null;
    const headers = { 'user-agent': 'Lohpath/0.1 (railway map)' }; if (im?.keyHeader && im.key) headers[im.keyHeader] = im.key;
    for (let k = 0; k < 2 && !b; k++) { try { const r = await fetch(tileUrl(S.url, z, x, y, im), { headers, signal: AbortSignal.timeout(10000) });
      if (r.ok && /^image\//.test(r.headers.get('content-type') || 'image/')) b = Buffer.from(await r.arrayBuffer()); else if (r.status === 404 || r.status === 401 || r.status === 403) return null; } catch {} }
    if (b && im && im.id !== 'sentinel' && isPlaceholder(b, f)) return null;
    if (!b) return null; await mkdir(join(tilesDir, dir, String(z), String(x)), { recursive: true }); await writeFile(f, b);
    return b;
  }
  // Pre-download tiles inside a bounding box, two at a time to be polite to the tile servers
  async function download({ bbox, zooms, sources }) {
    if (job.running) return; const list = [];
    const t = (lon, lat, z) => { const n = 2 ** z, r = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; };
    for (const src of sources) for (const z of zooms) { const [x0, y1] = t(bbox[0], bbox[1], z), [x1, y0] = t(bbox[2], bbox[3], z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) list.push([src, z, x, y]); }
    Object.assign(job, { running: true, done: 0, total: list.length, failed: 0, bytes: 0 });
    const worker = async () => { while (list.length && job.running) { const [s, z, x, y] = list.pop(); const b = await tile(s, z, x, y).catch(() => null); job.done++; if (b) job.bytes += b.length; else job.failed++; } };
    await Promise.all([worker(), worker()]); job.running = false;
  }

  async function handle(req) {
    await ready;
    const u = new URL(req.url), p = decodeURIComponent(u.pathname);
    let m;
    if ((m = p.match(/^\/tiles\/(\w+)\/(\d+)\/(\d+)\/(\d+)/))) {
      const b = await tile(m[1], +m[2], +m[3], +m[4]);
      return b ? new Response(b, { headers: { 'content-type': b[0] === 0x89 ? 'image/png' : TYPES['.' + (SOURCES[m[1]]?.ext || 'jpg')], 'cache-control': 'max-age=86400' } }) : new Response(null, { status: 404 });
    }
    if (p === '/api/settings') {
      if (req.method === 'POST') { const { usage, imageryInfo, providers, ...body } = await req.json(); void usage, imageryInfo, providers; if (body.imagery) body.imagery = { ...settings.imagery, ...body.imagery, key: body.imagery.key && !body.imagery.key.startsWith('••••') ? body.imagery.key : settings.imagery?.key || '' }; settings = { ...settings, ...body }; await writeFile(settingsFile, JSON.stringify(settings, null, 1)); gps.configure(settings.gps); }
      const im = imagery();
      return json({ ...settings, liveKey: settings.liveKey ? '••••' + settings.liveKey.slice(-4) : '', imagery: { ...settings.imagery, key: settings.imagery?.key ? '••••' + settings.imagery.key.slice(-4) : '' },
        imageryInfo: { id: im.id, max: im.max, attribution: im.attribution, name: im.name }, providers: Object.fromEntries(Object.entries(IMAGERY).map(([k, v]) => [k, { name: v.name, url: v.url, max: v.max }])) });
    }
    if (p === '/api/live') { // RailRadar live status for one train; the key never reaches the page
      if (settings.offline) return json({ error: 'offline' }, 503);
      if (!settings.liveKey) return json({ error: 'no key' }, 401);
      // keep within the plan's monthly requests (counted here, reset each calendar month in IST)
      const month = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
      if (settings.usage?.month !== month) settings.usage = { month, n: 0 };
      if (settings.usage.n >= (settings.livePlan || 500) && Date.now() - (settings.usage.at || 0) < 6 * 3600e3) return json({ error: 'monthly requests used up', usage: settings.usage }, 429);
      const no = (u.searchParams.get('no') || '').replace(/[^0-9A-Za-z]/g, ''), date = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('date') || '') ? u.searchParams.get('date') : '';
      settings.usage.n++; settings.usage.at = Date.now(); clearTimeout(saveUsage.h); saveUsage.h = setTimeout(saveUsage, 5000);
      const r = await fetch(`https://api.railradar.in/v1/trains/${no}/live?includeCoordinates=true${date ? '&date=' + date : ''}`, { headers: { authorization: `Bearer ${settings.liveKey}` }, signal: AbortSignal.timeout(15000) }).catch(e => ({ ok: false, status: 502, json: async () => ({ error: String(e) }) }));
      const body = await r.json().catch(() => ({})); 
      // RailRadar's own count is the true one: the same key may be used elsewhere, and its month starts on the billing day
      const lim = +r.headers?.get('x-ratelimit-limit-month'), left = r.headers?.get('x-ratelimit-remaining-month');
      if (lim > 0 && left != null) { settings.livePlan = lim; settings.usage.n = lim - +left; }
      return json({ ...body, usage: settings.usage, plan: settings.livePlan }, r.status || 502);
    }
    if (p === '/api/imagery-test') { // fetch one tile over New Delhi at the provider's top zoom and say what happened
      const im = imagery(), z = Math.min(im.max, 16), n = 2 ** z, x = Math.floor((77.209 + 180) / 360 * n), r = 28.6139 * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
      const headers = { 'user-agent': 'Lohpath/0.1 (railway map)' }; if (im.keyHeader && im.key) headers[im.keyHeader] = im.key;
      try { // two neighbouring tiles: identical bytes means the provider sent its "no data" placeholder
        const get = xx => fetch(tileUrl(im.url, z, xx, y, im), { headers, signal: AbortSignal.timeout(15000) });
        const [a, c] = await Promise.all([get(x), get(x + 1)]), ct = a.headers.get('content-type') || '';
        const ok = a.ok && /^image\//.test(ct); let note = '';
        if (ok && c.ok) { const [ba, bc] = await Promise.all([a.arrayBuffer(), c.arrayBuffer()]); if (Buffer.from(ba).equals(Buffer.from(bc))) note = 'placeholder'; }
        return json({ ok: ok && !note, status: a.status, type: ct, zoom: z, provider: im.id, note }); }
      catch (e) { return json({ ok: false, error: String(e.message || e), provider: im.id }); }
    }
    if (p === '/api/gps') return gps.stream();
    if (p === '/api/offline') {
      if (req.method === 'POST') { download(await req.json()); return json({ started: true }); }
      if (req.method === 'DELETE') { job.running = false; return json(job); }
      return json(job);
    }
    if (p === '/api/status') return json({ offline: settings.offline, gps: gps.status(), tiles: job });
    // static: /pack/* from the data pack, everything else from the app folder
    const base = p.startsWith('/pack/') ? pack : root, rel = p.startsWith('/pack/') ? p.slice(6) : (p === '/' ? 'dist/index.html' : p.slice(1));
    const f = normalize(join(base, rel)); if (!f.startsWith(normalize(base))) return new Response('no', { status: 403 });
    try { const b = await readFile(f); return new Response(b, { headers: { 'content-type': TYPES[extname(f)] || 'application/octet-stream' } }); }
    catch { return new Response('not found', { status: 404 }); }
  }
  return { handle, gps, settings: () => settings };
}
