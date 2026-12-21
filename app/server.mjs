// One request handler for the Electron app (custom protocol) and the dev server.
// Routes: static files, /tiles/<source>/z/x/y (disk cache, works offline), /api/settings, /api/live, /api/gps (event stream),
// /api/offline (pre-download tiles), /api/status.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { GpsHub } from './gps.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.geojson': 'application/json', '.map': 'application/json', '.woff2': 'font/woff2' };
export const SOURCES = {
  // Elevation, Mapzen/Tilezen Terrarium encoding, public dataset on AWS
  terrain: { url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', ext: 'png', max: 14 },
  // Sentinel-2 cloudless 2016 by EOX IT Services GmbH, CC BY 4.0 (contains modified Copernicus Sentinel data 2016)
  satellite: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', ext: 'jpg', max: 14 },
};

export function createServer({ root, pack, data }) {
  const tilesDir = join(data, 'tiles'), settingsFile = join(data, 'settings.json');
  let settings = { offline: false, liveKey: '', livePlan: 500, usage: { month: '', n: 0 }, gps: { kind: 'none', host: '192.168.43.1', port: 50000, udpPort: 10110 } };
  const ready = (async () => { await mkdir(tilesDir, { recursive: true }); try { settings = { ...settings, ...JSON.parse(await readFile(settingsFile, 'utf8')) }; } catch {} })();
  const gps = new GpsHub(); ready.then(() => gps.configure(settings.gps));
  const job = { running: false, done: 0, total: 0, failed: 0, bytes: 0 };
  const saveUsage = () => writeFile(settingsFile, JSON.stringify(settings, null, 1)).catch(() => {});
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

  async function tile(src, z, x, y) {
    const S = SOURCES[src]; if (!S || z > S.max) return null;
    const f = join(tilesDir, src, String(z), String(x), `${y}.${S.ext}`);
    try { return await readFile(f); } catch {}
    if (settings.offline) return null;
    // retry once; never wait more than 20 s for a tile
    let b = null;
    for (let k = 0; k < 2 && !b; k++) { try { const r = await fetch(S.url.replace('{z}', z).replace('{x}', x).replace('{y}', y), { headers: { 'user-agent': 'Lohpath/0.1 (offline railway map)' }, signal: AbortSignal.timeout(10000) });
      if (r.ok) b = Buffer.from(await r.arrayBuffer()); else if (r.status === 404) return null; } catch {} }
    if (!b) return null; await mkdir(join(tilesDir, src, String(z), String(x)), { recursive: true }); await writeFile(f, b);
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
      return b ? new Response(b, { headers: { 'content-type': TYPES['.' + SOURCES[m[1]].ext], 'cache-control': 'max-age=86400' } }) : new Response(null, { status: 404 });
    }
    if (p === '/api/settings') {
      if (req.method === 'POST') { const { usage, ...body } = await req.json(); void usage; settings = { ...settings, ...body }; await writeFile(settingsFile, JSON.stringify(settings, null, 1)); gps.configure(settings.gps); }
      return json({ ...settings, liveKey: settings.liveKey ? '••••' + settings.liveKey.slice(-4) : '' });
    }
    if (p === '/api/live') { // RailRadar live status for one train; the key never reaches the page
      if (settings.offline) return json({ error: 'offline' }, 503);
      if (!settings.liveKey) return json({ error: 'no key' }, 401);
      // keep within the plan's monthly requests (counted here, reset each calendar month in IST)
      const month = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
      if (settings.usage?.month !== month) settings.usage = { month, n: 0 };
      if (settings.usage.n >= (settings.livePlan || 500)) return json({ error: 'monthly requests used up', usage: settings.usage }, 429);
      const no = (u.searchParams.get('no') || '').replace(/[^0-9A-Za-z]/g, ''), date = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('date') || '') ? u.searchParams.get('date') : '';
      settings.usage.n++; clearTimeout(saveUsage.h); saveUsage.h = setTimeout(saveUsage, 5000);
      const r = await fetch(`https://api.railradar.in/v1/trains/${no}/live${date ? '?date=' + date : ''}`, { headers: { authorization: `Bearer ${settings.liveKey}` }, signal: AbortSignal.timeout(15000) }).catch(e => ({ ok: false, status: 502, json: async () => ({ error: String(e) }) }));
      const body = await r.json().catch(() => ({})); return json({ ...body, usage: settings.usage }, r.status || 502);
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
