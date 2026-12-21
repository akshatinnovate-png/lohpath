import test from 'node:test'; import assert from 'node:assert/strict'; import { RailGraph, dist } from './railgraph.mjs';
const m = 1/111195, xyOf = P => i => [77+P[i][0]*m, P[i][1]*m], ll = (x, y) => [77+x*m, y*m];
test('length follows the track', () => { const P = [[0,0],[0,1000],[0,2000]], g = new RailGraph([{n:[0,1,2],t:{}}], xyOf(P)); const r = g.route(ll(0,100), ll(0,1900)); assert.ok(Math.abs(r.len-1800) < 3, r.len); });
test('cannot reverse at a switch', () => { // branch joins so that A->B needs a reversal, but a longer loop is legal
  const P = [[0,0],[0,1000],[0,2000],[300,100],[300,-3000],[0,-3000]];
  const g = new RailGraph([{n:[0,1],t:{}},{n:[1,2],t:{}},{n:[3,1],t:{}}], xyOf(P)); assert.equal(g.route(ll(0,100), ll(300,100), {radius:50}).fail, 'no legal route'); });
test('opposite directions use opposite tracks, both on the left', () => { const P = []; const w1 = [], w2 = [];
  for (let i = 0; i <= 10; i++) { w1.push(P.push([0,i*500])-1); w2.push(P.push([5,i*500])-1); }
  const g = new RailGraph([{n:w1,t:{}},{n:w2,t:{}}], xyOf(P)); const up = g.route(ll(2.5,100), ll(2.5,4900)), dn = g.route(ll(2.5,4900), ll(2.5,100));
  const x = r => (r.pts[1][0]-77)/m; assert.ok(x(up) < 1, 'northbound on west track'); assert.ok(x(dn) > 4, 'southbound on east track'); });
test('avoids a shorter yard track', () => { const P = [[0,0],[0,500],[150,1000],[0,1500],[0,2000]]; const g = new RailGraph([{n:[0,1],t:{}},{n:[1,2,3],t:{}},{n:[1,3],t:{service:'yard'}},{n:[3,4],t:{}}], xyOf(P)); const r = g.route(ll(0,10), ll(0,1990)); assert.ok(r.len > 2010, r.len); });
test('reports missing track', () => { const g = new RailGraph([{n:[0,1],t:{}}], xyOf([[0,0],[0,1000]])); assert.match(g.route(ll(0,0), ll(50000,0)).fail, /no track near end/); });
test('bridges a small mapping gap', () => { const P = [[0,0],[0,1000],[0,1012],[0,2000]]; const g = new RailGraph([{n:[0,1],t:{}},{n:[2,3],t:{}}], xyOf(P), { gap: 30 }); assert.equal(g.gaps, 1, 'one connector joins both ends'); assert.ok(!g.route(ll(0,100), ll(0,1900)).fail); });
test('wide turn setting allows a sharp but real junction', () => { const P = [[0,0],[0,1000],[600,1500]]; const g = new RailGraph([{n:[0,1],t:{}},{n:[1,2],t:{}}], xyOf(P));
  assert.equal(g.route(ll(0,10), ll(590,1490), { radius: 30 }).fail, 'no legal route', 'strict rule refuses a 50 degree kink');
  assert.ok(g.route(ll(0,10), ll(590,1490), { radius: 30, maxTurn: 80*Math.PI/180 }).len > 0, 'wide setting allows it'); });
