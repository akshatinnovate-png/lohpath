// Report how well routed hops match the timetable.
// Usage: coverage.mjs timetable.sqlite hopsDir report.json
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [dbf, hd, rep] = process.argv.slice(2);
const db = new DatabaseSync(dbf, { readOnly: true });
const H = new Map(JSON.parse(readFileSync(`${hd}/hops.json`)).map(h => [`${h.a}>${h.b}`, h]));

// "good": both stations are near track, and the length is within 10% or 3 km of the timetable
function verdict(h) {
  if (!h) return 'not attempted';
  if (h.fail) return 'straight line: ' + h.fail;
  if (h.mode === 'reversals') return 'routed with reversals';
  if (Math.max(h.sa, h.sb) > 900) return 'station far from track';
  const d = Math.abs(h.len - h.km);
  if (d <= 3 || d / h.km <= 0.1) return 'good';
  return h.len > h.km ? 'too long' : 'too short';
}
const ROUTED = new Set(['good', 'too long', 'too short', 'station far from track', 'routed with reversals']);
const pct = n => `${n} (${(100 * n / trains.size).toFixed(1)}%)`;

const counts = {};
for (const h of H.values()) counts[verdict(h)] = (counts[verdict(h)] || 0) + 1;
console.log('hops', H.size, counts);

const trains = new Map();
let prev, cur;
for (const s of db.prepare('select no,code from stops order by no,seq').all()) {
  if (s.no !== cur) { cur = s.no; trains.set(cur, []); prev = null; }
  if (prev && prev !== s.code) trains.get(cur).push(`${prev}>${s.code}`);
  prev = s.code;
}
let full = 0, routed = 0;
const broken = [];
for (const [no, L] of trains) {
  const q = L.map(k => verdict(H.get(k)));
  if (q.every(x => x === 'good')) full++;
  if (q.every(x => ROUTED.has(x))) routed++; else broken.push(no);
}
console.log(`trains ${trains.size}; every hop good ${pct(full)}; unbroken line, any quality ${pct(routed)}`);

const bad = [...H.values()].filter(h => verdict(h) !== 'good').sort((a, b) => b.n - a.n);
console.log('most-used problem hops:');
for (const h of bad.slice(0, 25)) console.log(`  ${h.a}>${h.b} ${verdict(h)} timetable=${h.km.toFixed(0)} routed=${h.len?.toFixed(1) ?? '-'} trains=${h.n}`);
const far = new Map();
for (const h of H.values()) if (!h.fail) { if (h.sa > 900) far.set(h.a, h.sa | 0); if (h.sb > 900) far.set(h.b, h.sb | 0); }
console.log('stations over 900 m from any track:', far.size, [...far].slice(0, 30).map(x => x.join(' ')).join(', '));
writeFileSync(rep, JSON.stringify({ hops: counts, trains: trains.size, full, routed, broken, bad: bad.map(h => ({ ...h, why: verdict(h) })) }, null, 1));
