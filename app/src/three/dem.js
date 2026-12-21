// Elevation tiles (Terrarium encoding) and satellite tiles, loaded through the app's tile cache so they work offline once seen.
import { tileOf } from './geo.js';

const SIZE = 256;
async function pixels(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error(`${r.status}`);
  const bmp = await createImageBitmap(await r.blob()), c = new OffscreenCanvas(SIZE, SIZE), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, SIZE, SIZE); return g.getImageData(0, 0, SIZE, SIZE).data;
}

export class Dem {
  constructor() { this.tiles = new Map(); this.pending = new Map(); }
  key(z, x, y) { return `${z}/${x}/${y}`; }
  // Heights in metres, 256x256, row-major from the tile's north-west corner. Missing tiles are flat at sea level.
  load(z, x, y) {
    const k = this.key(z, x, y); if (this.tiles.has(k)) return Promise.resolve(this.tiles.get(k));
    if (this.pending.has(k)) return this.pending.get(k);
    const p = pixels(`tiles/terrain/${z}/${x}/${y}`).then(px => { const h = new Float32Array(SIZE * SIZE);
      for (let i = 0; i < h.length; i++) h[i] = px[4 * i] * 256 + px[4 * i + 1] + px[4 * i + 2] / 256 - 32768; return h; })
      .catch(() => { const h = new Float32Array(SIZE * SIZE); h.missing = true; return h; })
      .then(h => { this.tiles.set(k, h); this.pending.delete(k); if (this.tiles.size > 400) this.tiles.delete(this.tiles.keys().next().value); return h; });
    this.pending.set(k, p); return p;
  }
  async ensure(lonMin, latMin, lonMax, latMax, z) {
    const [x0, y1] = tileOf(lonMin, latMin, z), [x1, y0] = tileOf(lonMax, latMax, z), jobs = [];
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.floor(y0); y <= Math.floor(y1); y++) jobs.push(this.load(z, x, y));
    await Promise.all(jobs);
  }
  // Bilinear height; null when the tile is not loaded yet
  sample(lon, lat, z) {
    const [fx, fy] = tileOf(lon, lat, z), x = Math.floor(fx), y = Math.floor(fy), h = this.tiles.get(this.key(z, x, y)); if (!h) return null;
    const px = (fx - x) * SIZE - 0.5, py = (fy - y) * SIZE - 0.5, i = Math.max(0, Math.min(SIZE - 2, Math.floor(px))), j = Math.max(0, Math.min(SIZE - 2, Math.floor(py)));
    const u = Math.max(0, Math.min(1, px - i)), v = Math.max(0, Math.min(1, py - j)), a = h[j * SIZE + i], b = h[j * SIZE + i + 1], c = h[(j + 1) * SIZE + i], d = h[(j + 1) * SIZE + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }
}

export async function satellite(z, x, y) {
  try { const r = await fetch(`tiles/satellite/${z}/${x}/${y}?p=${encodeURIComponent(globalThis.__imagery?.id || 'sentinel')}`, { signal: AbortSignal.timeout(25000) }); if (!r.ok) return null; return await createImageBitmap(await r.blob()); } catch { return null; }
}
