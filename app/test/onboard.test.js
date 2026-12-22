import test from 'node:test';
import assert from 'node:assert/strict';
import { Network } from '../src/sim.js';
import { project, suggest, Tracker, scheduledAt } from '../src/onboard.js';

// Northbound line A-B-C (10 km each) and a parallel southbound train 5 m east on its own line.
const m = 1 / 111195, Y = k => Math.round(k * m * 1e6), X = (dx) => Math.round((77 + dx * m) * 1e6);
const bin = new Int32Array([X(0), Y(0), X(0), Y(10000), X(0), Y(10000), X(0), Y(20000), X(5), Y(20000), X(5), Y(0)]);
const pack = {
  stations: [['A', 'Alpha', 0, 77, 1, 1, ''], ['B', 'Beta', 10000 * m, 77, 1, 1, ''], ['C', 'Gamma', 20000 * m, 77, 1, 1, '']],
  hops: [[0, 2, 10, 0], [2, 2, 10, 0], [4, 2, 20, 0]], hopsBin: bin,
  trains: [['11111', 'Up', 'express', 127, 20260101, 20271231, [0, 28800, 28800, 0, 1, 29400, 29520, 1, 2, 30120, 30120, -1]],
           ['22222', 'Down', 'express', 127, 20260101, 20271231, [2, 28800, 28800, 2, 0, 30000, 30000, -1]]],
};
const ist = (h, mi, s = 0) => Date.UTC(2026, 11, 21, h, mi, s) - 5.5 * 3600e3;

test('projection finds route metres and distance off track', () => {
  const n = new Network(pack), p = project(n, n.byNo.get('11111'), [77 + 30 * m, 15000 * m]);
  assert.ok(Math.abs(p.m - 15000) < 1); assert.ok(Math.abs(p.d - 30) < 0.5); assert.ok(Math.abs(p.hd) < 1 || Math.abs(p.hd - 360) < 1);
});
test('scheduled time inverts the speed profile', () => {
  const n = new Network(pack), t = n.byNo.get('11111');
  assert.equal(scheduledAt(n, t, 0), 28800); assert.ok(Math.abs(scheduledAt(n, t, 5000) - 29100) < 1, 'halfway at half time'); n.routeLen(t); const atB = t._cum[1]; assert.equal(scheduledAt(n, t, atB), 29520, 'at a station: its departure time'); assert.ok(Math.abs(scheduledAt(n, t, atB - 0.01) - 29400) < 1, 'just before: the arrival');
});
test('suggests the northbound train for a northbound fix, not the parallel southbound one', () => {
  const n = new Network(pack), r = suggest(n, { lat: 5000 * m, lon: 77 + 2 * m, course: 0, kmh: 90 }, ist(8, 5));
  assert.equal(r[0].t.no, '11111'); assert.ok(r.length === 1 || r[1].score > r[0].score + 10);
  const s = suggest(n, { lat: 5000 * m, lon: 77 + 3 * m, course: 180, kmh: 90 }, ist(8, 5)); assert.equal(s[0].t.no, '22222');
});
test('tracker follows fixes, coasts through a tunnel, and reports delay', () => {
  const n = new Network(pack), t = n.byNo.get('11111'), k = new Tracker(n, t, 20261221);
  // 3 minutes late: at 08:08 the train is where the timetable puts it at 08:05 (5 km)
  for (let s = -20; s <= 0; s += 2) k.update({ lon: 77, lat: (5000 + s * 25) * m, kmh: 90 }, ist(8, 8, 40 + s));
  const a = k.state(ist(8, 8, 40)); assert.ok(Math.abs(a.s - 5000) < 60, `at ${a.s}`); assert.ok(Math.abs(a.delay - 3.67) < 0.5, `delay ${a.delay}`); assert.equal(a.estimating, false);
  const b = k.state(ist(8, 9, 40)); assert.ok(b.estimating, 'no fix for a minute'); assert.ok(Math.abs(b.s - 6500) < 200, `coasted to ${b.s}`);
});
test('a fix far from the route is ignored', () => {
  const n = new Network(pack), k = new Tracker(n, n.byNo.get('11111'), 20261221);
  assert.equal(k.update({ lon: 77.05, lat: 5000 * m }, ist(8, 5)), false); assert.equal(k.state(ist(8, 5)), null);
});

test('a live report pins the train to the reported spot at the report time', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { anchor } = await import('../src/live.js');
  const n = new Network(pack), t = n.byNo.get('11111');
  // 5 km past A, reported at 08:20 IST: the timetable has it there at 08:05, so it is 15 min late
  const run = { lastUpdatedAt: '2026-12-21T08:20:00+05:30', delayMinutes: 9, currentLocation: { stationCode: 'A', distanceFromLastStationKm: 5, status: 'running' } };
  const a = anchor(n, t, 20261221, run); assert.ok(Math.abs(a.min - 15) < 0.05, `delay ${a.min}`);
  n.setDelay('11111', a.min, 20261221); const s = n.state(t, ist(8, 20));
  assert.ok(Math.abs(n.along(s) - 5000) < 5, `at ${n.along(s)} m`);
  // standing at B at 08:30 with a reported 10 min delay: it must still be there, so at least 18 min late
  const halt = anchor(n, t, 20261221, { lastUpdatedAt: '2026-12-21T08:30:00+05:30', delayMinutes: 10, currentLocation: { stationCode: 'B', isHalt: true, status: 'at-station' } });
  assert.equal(halt.min, 18); n.setDelay('11111', halt.min, 20261221); assert.equal(n.state(t, ist(8, 30)).phase, 'halt');
  // a delay for another day's run is ignored
  n.setDelay('11111', 60, 20261220); assert.equal(n.state(t, ist(8, 5)).delay, 0);
});

test('the live scheduler asks about the opened train first, keeps to the budget, and spaces requests', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { LiveFeed } = await import('../src/live.js');
  const n = new Network(pack), asked = [];
  const api = async url => { asked.push(new URL(url, 'http://x/').searchParams.get('no')); return { usage: { n: asked.length }, data: { delayMinutes: 3 } }; };
  const f = new LiveFeed({ api, net: n }), st = { liveKey: 'k', livePlan: 30000 };
  const want = { selected: { no: '11111', run: 20261221 }, visible: [{ no: '22222', run: 20261221 }] };
  await f.step(want, st); assert.deepEqual(asked, ['11111']);
  await f.step(want, st); assert.equal(asked.length, 1, 'no second request within 2 s');
  f.last -= 3000; await f.step(want, st); assert.deepEqual(asked, ['11111', '22222'], 'then a visible train');
  f.last -= 3000; await f.step(want, st); assert.equal(asked.length, 2, 'both fresh: nothing to ask');
  assert.equal(f.fresh('11111').min, 3);
  const g = new LiveFeed({ api, net: n }), rest = { ...want, selected: null }; g.tokens = 0; g.lastStep = Date.now(); await g.step(rest, { liveKey: 'k', livePlan: 30000 }); assert.equal(asked.length, 2, 'no budget left: other trains wait');
  await new LiveFeed({ api, net: n }).step(want, { liveKey: '', livePlan: 500 }); assert.equal(asked.length, 2, 'no key: never asks');
});
