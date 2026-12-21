import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNmea, GpsHub } from '../gps.mjs';

const withCk = s => { let c = 0; for (const ch of s) c ^= ch.charCodeAt(0); return `$${s}*${c.toString(16).toUpperCase().padStart(2, '0')}`; };

test('RMC gives position, speed and course', () => {
  const p = parseNmea(withCk('GPRMC,083559.00,A,3317.1234,N,07454.5678,E,45.0,123.4,211226,,,A'));
  assert.ok(p.valid); assert.ok(Math.abs(p.lat - (33 + 17.1234 / 60)) < 1e-9); assert.ok(Math.abs(p.lon - (74 + 54.5678 / 60)) < 1e-9);
  assert.ok(Math.abs(p.kmh - 83.34) < 0.01); assert.equal(p.course, 123.4); assert.equal(new Date(p.time).toISOString(), '2026-12-21T08:35:59.000Z');
});
test('bad checksum and no-fix sentences are rejected', () => {
  assert.equal(parseNmea('$GPRMC,083559.00,A,3317.1234,N,07454.5678,E,45.0,123.4,211226,,,A*00'), null);
  assert.equal(parseNmea(withCk('GPRMC,083559.00,V,,,,,,,211226,,,N')).valid, false);
  assert.equal(parseNmea(withCk('GNGGA,083559.00,,,,,0,00,99.9,,M,,M,,')).valid, false);
});
test('southern and western hemispheres are negative', () => { const p = parseNmea(withCk('GPGGA,1,1230.0,S,04500.0,W,1,08,0.9,10.0,M,,M,,')); assert.equal(p.lat, -12.5); assert.equal(p.lon, -45); assert.equal(p.sats, 8); });
test('hub merges sentences into fixes', () => {
  const h = new GpsHub(), got = []; h.clients.add({ enqueue: s => got.push(JSON.parse(s.slice(6))) });
  h.feed(withCk('GPGGA,083559.00,2830.0,N,07712.0,E,1,09,0.8,216.0,M,,M,,'));
  h.feed(withCk('GPRMC,083559.00,A,2830.0,N,07712.0,E,54.0,90.0,211226,,,A'));
  const f = got.at(-1).fix; assert.equal(f.lat, 28.5); assert.equal(f.sats, 9); assert.ok(f.kmh > 99 && f.kmh < 101); assert.equal(h.lines, 2);
});
