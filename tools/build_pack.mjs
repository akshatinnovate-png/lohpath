// Build the app's offline data pack.
// Usage: build_pack.mjs timetable.sqlite hopsDir railDir boundaryDir outDir
// Writes: stations.json, trains.json, hops.json + hops.bin, network.json + network.bin, platforms.bin, meta.json
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, cpSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [dbf, hopsDir, railDir, bndDir, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const db = new DatabaseSync(dbf, { readOnly: true });

// Stations: [code, name, lat, lon, trains, positionFromOsm]
const stations = db.prepare('select code,name,lat,lon,n_trains,pos_src,osm_name,state from stations order by n_trains desc').all();
const sIdx = new Map(stations.map((s, i) => [s.code, i]));
const tidy = s => s.replace(/\s*\b(railway station|railway stn|station|rly stn)\b\.?\s*$/i, '').trim();
const title = s => tidy(s).toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\bJn\b/g, 'Jn').replace(/\s+/g, ' ').trim();
writeFileSync(`${out}/stations.json`, JSON.stringify(stations.map(s => [s.code, title(s.osm_name && s.osm_name.length > 2 ? s.osm_name : s.name),
  +s.lat.toFixed(6), +s.lon.toFixed(6), s.n_trains, s.pos_src === 'osm' ? 1 : 0, s.state || ''])));
log(stations.length, 'stations');

// Hops: index into hops.bin (int32 lon,lat * 1e6). q: 0 good, 1 approx length, 2 reversal, 3 straight line
const hops = JSON.parse(readFileSync(`${hopsDir}/hops.json`, 'utf8'));
const hIdx = new Map(hops.map((h, i) => [`${h.a}>${h.b}`, i]));
const quality = h => h.fail ? 3 : h.mode === 'reversals' ? 2 : (Math.abs(h.len - h.km) <= 3 || Math.abs(h.len - h.km) / h.km <= 0.1) ? 0 : 1;
writeFileSync(`${out}/hops.json`, JSON.stringify(hops.map(h => [h.off / 8, h.cnt, +h.len.toFixed(3), quality(h)])));
copyFileSync(`${hopsDir}/hops.bin`, `${out}/hops.bin`);
log(hops.length, 'hops');

// Trains: [no, name, class, days bitmask Mon=1, validFrom, validTo, stops: flat [station, arr, dep, hopToNext, ...]]
// Times are seconds after midnight of the start day (IST); can exceed 86400 on multi-day runs.
const stops = db.prepare('select no,seq,code,arr,dep,km from stops order by no,seq').all();
const byNo = new Map();
for (const s of stops) { if (!byNo.has(s.no)) byNo.set(s.no, []); byNo.get(s.no).push(s); }
const trains = db.prepare('select no,name,class,days,valid_from,valid_to from trains order by no').all();
let missingHop = 0;
const T = trains.map(t => {
  const L = byNo.get(t.no), flat = [];
  L.forEach((s, i) => {
    const n = L[i + 1];
    const hop = n && n.code !== s.code ? hIdx.get(`${s.code}>${n.code}`) ?? -1 : -1;
    if (n && n.code !== s.code && hop < 0) missingHop++;
    flat.push(sIdx.get(s.code), s.arr, s.dep, hop);
  });
  return [t.no, title(t.name), t.class, t.days, +t.valid_from, +t.valid_to, flat];
});
writeFileSync(`${out}/trains.json`, JSON.stringify(T));
log(T.length, 'trains,', missingHop, 'sections without a hop');

// Track network: every rail line simplified to ~1.5 m, with flags for drawing and 3D
const nb = readFileSync(`${railDir}/nodes.bin`), xy = new Int32Array(nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.length));
const P = i => [xy[2 * i] / 1e7, xy[2 * i + 1] / 1e7];
const RAD = Math.PI / 180;
function simplify(pts, tol) { // Douglas-Peucker in local metres
  if (pts.length < 3) return pts;
  const k = Math.cos(pts[0][1] * RAD) * 111320, m = pts.map(p => [p[0] * k, p[1] * 110540]), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let best = -1, bd = tol;
    const [ax, ay] = m[a], [bx, by] = m[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (m[i][0] - ax) - dx * (m[i][1] - ay)) / L; if (d > bd) { bd = d; best = i; } }
    if (best > 0) { keep[best] = 1; st.push([a, best], [best, b]); } }
  return pts.filter((_, i) => keep[i]);
}
const FLAG = { electrified: 1, bridge: 2, tunnel: 4, service: 8, narrow: 16, metro: 32, construction: 64, metre: 128 };
function flags(t) {
  let f = 0; const g = +(t.gauge || '1676').split(';')[0];
  if (t.electrified && t.electrified !== 'no') f |= FLAG.electrified;
  if (t.bridge && t.bridge !== 'no') f |= FLAG.bridge;
  if (t.tunnel && t.tunnel !== 'no') f |= FLAG.tunnel;
  if (t.service) f |= FLAG.service;
  if (t.railway === 'narrow_gauge' || g < 900) f |= FLAG.narrow;
  else if (g < 1400 && g >= 900) f |= FLAG.metre;
  if (['light_rail', 'subway', 'monorail'].includes(t.railway)) f |= FLAG.metro;
  if (t.railway === 'construction') f |= FLAG.construction;
  return f | ((+t.layer || 0) + 8 & 15) << 8;
}
const ways = readFileSync(`${railDir}/ways.jsonl`, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const coords = [], index = []; let pts = 0;
for (const w of ways) {
  if (w.t.railway === 'construction' && !['rail', 'narrow_gauge'].includes(w.t.construction)) continue;
  const s = simplify(w.n.map(P), 1.5); index.push([pts, s.length, flags(w.t), w.t.maxspeed ? parseInt(w.t.maxspeed) || 0 : 0, w.t['bridge:name'] || w.t.name || '']);
  for (const p of s) coords.push(Math.round(p[0] * 1e6), Math.round(p[1] * 1e6)); pts += s.length;
}
writeFileSync(`${out}/network.bin`, Buffer.from(new Int32Array(coords).buffer));
writeFileSync(`${out}/network.json`, JSON.stringify({ flags: FLAG, ways: index }));
log(index.length, 'track lines,', pts, 'points');

// Platforms: outlines or centre lines, for 3D stations. [offset, count, closed]
const plats = readFileSync(`${railDir}/platforms.jsonl`, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const pc = [], pi = []; let pp = 0;
for (const w of plats) { const s = simplify(w.n.map(P), 0.5); pi.push([pp, s.length, w.n[0] === w.n.at(-1) ? 1 : 0, w.t.ref || '']); for (const p of s) pc.push(Math.round(p[0] * 1e6), Math.round(p[1] * 1e6)); pp += s.length; }
writeFileSync(`${out}/platforms.bin`, Buffer.from(new Int32Array(pc).buffer));
writeFileSync(`${out}/platforms.json`, JSON.stringify(pi));
log(pi.length, 'platforms');

// Boundaries are prepared by mapshaper (see build step in README); copied if present
if (existsSync(`${bndDir}/../fonts`)) cpSync(`${bndDir}/../fonts`, `${out}/fonts`, { recursive: true });
for (const f of ['india.geojson', 'states.geojson']) if (existsSync(`${bndDir}/${f}`)) copyFileSync(`${bndDir}/${f}`, `${out}/${f}`);

const meta = Object.fromEntries(db.prepare('select k,v from meta').all().map(r => [r.k, r.v]));
writeFileSync(`${out}/meta.json`, JSON.stringify({ ...meta, built: new Date().toISOString(), stations: stations.length, trains: T.length, hops: hops.length,
  attribution: ['© OpenStreetMap contributors (ODbL)', 'Timetable: community GTFS by P. Radha Krishna', 'India boundary: DataMeet (CC0), states: DataMeet (CC BY 4.0)'] }));
log('pack written to', out);
