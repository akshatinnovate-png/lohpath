import test from 'node:test'; import assert from 'node:assert/strict';
globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } };
const { LiveFeed, why } = await import('../src/live.js');
const feed = answer => { localStorage.m = {}; const asked = [], net = { byNo: new Map(), setDelay() {} };
  const f = new LiveFeed({ net, api: async u => { asked.push(u.match(/no=(\w+)/)[1]); return answer; } }); f.asks = asked; return f; };
const ok = { data: { delayMinutes: 7 }, usage: { n: 1 } };
test('free plan: map trains never use up requests, and an opened train is asked at once even with no budget left', async () => {
  const f = feed(ok), s = { liveKey: 'x', livePlan: 500 };
  await f.step({ visible: [{ no: '1', run: 0 }, { no: '2', run: 0 }] }, s); assert.deepEqual(f.asks, []);
  f.tokens = 0; await f.step({ selected: { no: '9', run: 0 }, visible: [{ no: '1', run: 0 }] }, s); assert.deepEqual(f.asks, ['9']); assert.equal(f.rec.get('9').min, 7);
});
test('bigger plans still cover trains on screen', async () => { const f = feed(ok); await f.step({ visible: [{ no: '1', run: 0 }] }, { liveKey: 'x', livePlan: 30000 }); assert.deepEqual(f.asks, ['1']); });
test('offline mode sends nothing', async () => { const f = feed(ok); await f.step({ selected: { no: '9', run: 0 } }, { liveKey: 'x', offline: true }); assert.deepEqual(f.asks, []); });
test('provider errors become readable text', () => {
  assert.match(why({ error: { code: 'UNAUTHORIZED' } }), /does not recognise/); assert.match(why({ error: { code: 'LIVE_DATA_UNAVAILABLE' } }), /no live report/);
  assert.match(why({ error: { code: 'SERVICE_UNAVAILABLE' } }), /having trouble/); assert.match(why({ error: { code: 'FORBIDDEN' } }), /not active/); });
test('a train passing a small station we do not list is placed by its distance between stops; a diverted one is not placed', async () => {
  const { anchor } = await import('../src/live.js'), { scheduledAt } = await import('../src/onboard.js'); void scheduledAt;
  const t = { st: [0, 1], hop: [0], arr: [0, 36000], dep: [28800, 36000], _len: 1, _cum: [0, 100000] };
  const net = { byCode: new Map([['A', 0], ['B', 1]]), routeLen() {} };
  const d = { lastUpdatedAt: '2026-12-21T09:20:00+05:30', delayMinutes: 5, previousHalt: { stationCode: 'A', distance: 200 }, nextHalt: { stationCode: 'B', distance: 300 }, currentLocation: { stationCode: 'TINY', status: 'departed', distanceFromOriginKm: 250, distanceFromLastStationKm: 2 } };
  const a = anchor(net, t, 20261221, d); assert.ok(Math.abs(a.min - 20) < 0.1, `delay ${a.min}`);   // halfway is due 09:00
  assert.equal(anchor(net, t, 20261221, { ...d, currentLocation: { ...d.currentLocation, isDiverted: true } }), null);
});
test('with two runs on the way, the one with a live report is followed', async () => {
  const { Network } = await import('../src/sim.js'); const at = Date.parse('2026-12-21T16:15:00+05:30');
  class N extends Network { constructor() { super({ trains: [], stations: [['A', 'A', 28, 77], ['B', 'B', 13, 80]], hops: [] }); } runsOn() { return true; } }
  const n = new N(), t = { no: '1', st: [0, 1], hop: [-1], first: 58200, last: 190000, dep: [58200, 190000], arr: [58200, 190000] };
  assert.equal(n.state(t, at).run, 20261221); n.setDelay('1', 10, 20261220); assert.equal(n.state(t, at).run, 20261220); assert.equal(n.state(t, at).delay, 10);
});
