import test from 'node:test';
import assert from 'node:assert/strict';
import { Network, profile, istParts } from '../src/sim.js';

// Two stations 10 km apart on a straight north-south track; one daily train 08:00 -> 08:10, then on to C overnight.
const m = 1 / 111195, bin = new Int32Array([77e6, 0, 77e6, Math.round(10000 * m * 1e6), 77e6, Math.round(10000 * m * 1e6), 77e6, Math.round(20000 * m * 1e6)]);
const pack = {
  stations: [['A', 'Alpha', 0, 77, 1, 1, ''], ['B', 'Beta', 10000 * m, 77, 1, 1, ''], ['C', 'Gamma', 20000 * m, 77, 1, 1, '']],
  hops: [[0, 2, 10, 0], [2, 2, 10, 0]],
  hopsBin: bin,
  trains: [['12345', 'Test Exp', 'express', 127, 20260101, 20271231, [0, 28800, 28800, 0, 1, 29400, 29520, 1, 2, 90000, 90000, -1]]],
};
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600e3;

test('IST date parts', () => { const p = istParts(ist(2026, 12, 21, 0, 30)); assert.equal(p.date, 20261221); assert.equal(p.dow, 0); assert.equal(Math.round(p.sec), 1800); });
test('profile covers the distance and stops at both ends', () => {
  for (const [L, T] of [[10000, 600], [500, 120], [10000, 60]]) { assert.ok(Math.abs(profile(L, T, T)[0] - L) < 1e-6); assert.equal(profile(L, T, 0)[1], 0); assert.ok(Math.abs(profile(L, T, T)[1]) < 1e-9); }
  assert.ok(profile(10000, 600, 300)[1] > 10000 / 600, 'cruise faster than the average');
});
test('train halts, runs and arrives on time', () => {
  const n = new Network(pack), t = n.byNo.get('12345');
  assert.equal(n.state(t, ist(2026, 12, 21, 7, 0)), null, 'not yet running an hour early');
  const a = n.state(t, ist(2026, 12, 21, 7, 55)); assert.equal(a.phase, 'ready');
  const r = n.state(t, ist(2026, 12, 21, 8, 5)); assert.equal(r.phase, 'run'); assert.ok(Math.abs(r.lat / m - 5000) < 50, 'halfway at half time'); assert.ok(r.v > 60);
  const h = n.state(t, ist(2026, 12, 21, 8, 11)); assert.equal(h.phase, 'halt'); assert.equal(n.stations[t.st[h.at]].code, 'B');
});
test('overnight run is found from the previous day', () => {
  const n = new Network(pack), t = n.byNo.get('12345'), s = n.state(t, ist(2026, 12, 22, 0, 30));
  assert.equal(s.run, 20261221); assert.equal(s.phase, 'run'); assert.ok(s.lat / m > 10000 && s.lat / m < 20000);
});
test('running days are respected', () => {
  const p = structuredClone(pack); p.hopsBin = bin; p.trains[0][3] = 1; // Mondays only; 21 Dec 2026 is a Monday
  const n = new Network(p), t = n.byNo.get('12345');
  assert.ok(n.state(t, ist(2026, 12, 21, 8, 5))); assert.equal(n.state(t, ist(2026, 12, 22, 8, 5)), null);
});
test('live delay shifts the position back', () => {
  const n = new Network(pack), t = n.byNo.get('12345'); n.delay.set('12345', { min: 5 });
  const s = n.state(t, ist(2026, 12, 21, 8, 6)); assert.equal(s.phase, 'run'); assert.ok(s.lat / m < 1000, 'one minute out of A');
});
test('route metres round trip', () => {
  const n = new Network(pack), t = n.byNo.get('12345'), s = n.state(t, ist(2026, 12, 22, 0, 30));
  const d = n.along(s), b = n.segAt(t, d); assert.equal(b.seg, s.seg); assert.ok(Math.abs(b.s - s.s) < 1e-6); assert.ok(Math.abs(n.routeLen(t) - 20000) < 30);
});
