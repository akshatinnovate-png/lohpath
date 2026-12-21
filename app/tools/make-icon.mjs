// Draws the app icon (512x512 PNG) with no image libraries: a dark rounded tile, two rails in perspective, and a train nose.
// Run: node tools/make-icon.mjs build/icon.png
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { deflateSync } from 'node:zlib';

const N = 512, px = new Uint8Array(N * N * 4), out = process.argv[2] || 'build/icon.png';
const mix = (a, b, t) => a + (b - a) * t, clamp = x => Math.max(0, Math.min(1, x));
function blend(i, [r, g, b], a) { const k = 4 * i; px[k] = mix(px[k], r, a); px[k + 1] = mix(px[k + 1], g, a); px[k + 2] = mix(px[k + 2], b, a); px[k + 3] = Math.max(px[k + 3], a * 255); }
const roundBox = (x, y, cx, cy, hw, hh, r) => { const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
const seg = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); };

for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const i = y * N + x, cx = x + 0.5, cy = y + 0.5;
  // tile with a deep blue to night gradient
  const tile = roundBox(cx, cy, 256, 256, 240, 240, 96); if (tile > 1) continue;
  const g = cy / N; blend(i, [mix(30, 8, g), mix(64, 18, g), mix(140, 40, g)], clamp(1 - tile));
  // sunrise glow behind the horizon
  const glow = Math.hypot(cx - 256, (cy - 250) * 1.6); blend(i, [255, 150, 70], clamp(1 - glow / 210) * 0.55 * (0.25 + 0.75 * clamp((272 - cy) / 20)));
  // rails converging to the horizon, and sleepers
  if (cy > 268 && cy < 470) { const t = (cy - 262) / 208, rows = [0.12, 0.27, 0.45, 0.66, 0.9]; for (const r of rows) { const yy = 262 + r * 208, hw = 24 + r * 160, th = 3 + r * 9;
    if (Math.abs(cy - yy) < th && Math.abs(cx - 256) < hw) blend(i, [150, 120, 90], 0.9); } void t; }
  for (const s of [-1, 1]) { const d = seg(cx, cy, 256 + s * 14, 262, 256 + s * 150, 470); blend(i, [225, 232, 245], clamp(1 - (d - 5) / 1.5)); }
  // train nose: an orange rounded front with a dark windscreen and two lamps
  const body = roundBox(cx, cy, 256, 196, 92, 70, 46); if (body < 1) blend(i, [246, 132, 44], clamp(1 - body));
  const glass = roundBox(cx, cy, 256, 178, 66, 26, 18); if (glass < 1) blend(i, [20, 30, 48], clamp(1 - glass));
  const stripe = roundBox(cx, cy, 256, 234, 92, 6, 4); if (stripe < 1) blend(i, [255, 236, 200], clamp(1 - stripe) * 0.9);
  for (const s of [-1, 1]) { const lamp = Math.hypot(cx - 256 - s * 54, cy - 248) - 9; if (lamp < 1) blend(i, [255, 252, 225], clamp(1 - lamp)); }
}

// minimal PNG writer
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc(N * (N * 4 + 1)); for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; Buffer.from(px.buffer, y * N * 4, N * 4).copy(raw, y * (N * 4 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out);
