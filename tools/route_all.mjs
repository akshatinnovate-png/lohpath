// Route every distinct station-to-station hop on real track, in parallel.
// Usage: route_all.mjs railDir timetable.sqlite outDir [workers] [sampleEvery]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { RailGraph, dist } from './railgraph.mjs';

function load(dir) {
  const b = readFileSync(`${dir}/nodes.bin`);
  const xy = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const ways = readFileSync(`${dir}/ways.jsonl`, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    .filter(w => ['rail', 'narrow_gauge'].includes(w.t.railway));
  return new RailGraph(ways, i => [xy[2 * i] / 1e7, xy[2 * i + 1] / 1e7], { gap: 30 });
}

if (!isMainThread) {
  const { dir, share } = workerData, next = new Int32Array(share), g = load(dir);
  parentPort.on('message', jobs => {
    const out = [];
    for (;;) {
      const i = Atomics.add(next, 0, 1);
      if (i >= jobs.length) break;
      // strict first, then looser rules; last resort is a straight line, flagged so the app can show it as approximate
      const j = jobs[i], max = Math.max(30000, j.km * 1000 * 2.5); let r, mode;
      for ([mode, r] of [['strict', 0], ['wide turns', 80], ['reversals', 179]]) { r = g.route(j.A, j.B, { max, maxTurn: r * Math.PI / 180 || undefined }); if (!r.fail) break; }
      if (r.fail && !/no track/.test(r.fail)) { const s = g.route(j.A, j.B, { max: max * 2, maxTurn: Math.PI }); if (!s.fail) { r = s; mode = 'reversals'; } }
      out.push(r.fail ? { i, fail: r.fail, mode: 'straight', len: dist(j.A, j.B), sa: 0, sb: 0, pts: [j.A, j.B].map(p => [Math.round(p[0] * 1e6), Math.round(p[1] * 1e6)]) }
        : { i, mode, len: r.len, sa: r.snapA, sb: r.snapB, pts: r.pts.map(p => [Math.round(p[0] * 1e6), Math.round(p[1] * 1e6)]) });
      if (out.length >= 200) parentPort.postMessage({ out: out.splice(0) });
    }
    parentPort.postMessage({ out, end: 1 });
  });
  parentPort.postMessage({ ready: g.e.length });
} else {
  const [dir, dbf, od, W = '3', every = '1'] = process.argv.slice(2), t0 = Date.now();
  const secs = () => ((Date.now() - t0) / 1000) | 0;
  mkdirSync(od, { recursive: true });
  const db = new DatabaseSync(dbf, { readOnly: true });
  const st = new Map(db.prepare('select code,lat,lon from stations').all().map(s => [s.code, [s.lon, s.lat]]));
  let jobs = db.prepare(`select a.code a, b.code b, avg(b.km-a.km) km, count(*) n
    from stops a join stops b on b.no=a.no and b.seq=a.seq+1 where a.code<>b.code group by 1,2`).all().map(j => ({ ...j }));
  if (+every > 1) jobs = jobs.filter((_, i) => i % +every === 0);
  for (const j of jobs) { j.A = st.get(j.a); j.B = st.get(j.b); }
  jobs.sort((p, q) => q.km - p.km);
  console.log(`${jobs.length} distinct hops`);
  const share = new SharedArrayBuffer(4), res = new Array(jobs.length);
  let left = +W, done = 0;
  for (let i = 0; i < +W; i++) {
    const w = new Worker(new URL(import.meta.url), { workerData: { dir, share }, resourceLimits: { maxOldGenerationSizeMb: 2000 } });
    w.on('message', m => {
      if (m.ready) { if (!i) console.log(`${m.ready} track edges incl. gap bridges, loaded in ${secs()}s`); w.postMessage(jobs); return; }
      for (const r of m.out) { res[r.i] = r; done++; }
      if (m.end) { w.terminate(); if (!--left) finish(); }
    });
    w.on('error', e => { console.error(e); process.exit(1); });
  }
  function finish() {
    const chunks = [], idx = [];
    let off = 0;
    res.forEach((r, i) => {
      const j = jobs[i], rec = { a: j.a, b: j.b, km: j.km, n: j.n };
      rec.mode = r.mode; if (r.fail) rec.fail = r.fail;
      {
        const a = new Int32Array(r.pts.flat());
        Object.assign(rec, { len: r.len / 1000, sa: r.sa, sb: r.sb, off, cnt: r.pts.length });
        chunks.push(Buffer.from(a.buffer)); off += a.byteLength;
      }
      idx.push(rec);
    });
    writeFileSync(`${od}/hops.bin`, Buffer.concat(chunks));
    writeFileSync(`${od}/hops.json`, JSON.stringify(idx));
    console.log(`${done}/${jobs.length} hops processed in ${secs()}s, ${(off / 1e6).toFixed(1)} MB of track lines`);
  }
}
