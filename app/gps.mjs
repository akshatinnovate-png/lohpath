// GPS input for onboard mode. Your Android phone sends standard NMEA sentences over its hotspot, using any
// "GPS over network" app: either we connect to it (TCP client) or it sends to us (UDP). No internet needed.
import net from 'node:net';
import dgram from 'node:dgram';

const ck = s => { let c = 0; for (const ch of s) c ^= ch.charCodeAt(0); return c; };
const deg = (v, h) => { if (!v) return NaN; const d = Math.floor(+v / 100), m = +v - d * 100; return (d + m / 60) * (h === 'S' || h === 'W' ? -1 : 1); };

// Parse one NMEA sentence into a partial fix, or null. Checks the checksum when present.
export function parseNmea(line) {
  line = line.trim(); if (!line.startsWith('$')) return null;
  const star = line.indexOf('*'), body = line.slice(1, star < 0 ? undefined : star);
  if (star >= 0 && parseInt(line.slice(star + 1, star + 3), 16) !== ck(body)) return null;
  const f = body.split(','), type = f[0].slice(2);
  if (type === 'RMC') { if (f[2] !== 'A') return { valid: false };
    const t = f[1], d = f[9]; const time = t && d ? Date.UTC(2000 + +d.slice(4, 6), +d.slice(2, 4) - 1, +d.slice(0, 2), +t.slice(0, 2), +t.slice(2, 4), +t.slice(4)) : undefined;
    return { valid: true, lat: deg(f[3], f[4]), lon: deg(f[5], f[6]), kmh: f[7] ? +f[7] * 1.852 : undefined, course: f[8] ? +f[8] : undefined, time }; }
  if (type === 'GGA') { if (!+f[6]) return { valid: false }; return { valid: true, lat: deg(f[2], f[3]), lon: deg(f[4], f[5]), sats: +f[7], hdop: +f[8], alt: +f[9] }; }
  if (type === 'VTG') return f[7] ? { kmh: +f[7], course: f[1] ? +f[1] : undefined } : null;
  return null;
}

export class GpsHub {
  constructor() { this.clients = new Set(); this.fix = null; this.state = 'off'; this.cfg = { kind: 'none' }; this.lines = 0; }
  configure(cfg = {}) {
    if (JSON.stringify(cfg) === JSON.stringify(this.cfg) && this.state !== 'off') return;
    this.stop(); this.cfg = { ...cfg };
    if (cfg.kind === 'tcp') this.#tcp(); else if (cfg.kind === 'udp') this.#udp(); else this.state = 'off';
  }
  stop() { clearTimeout(this.retry); this.sock?.destroy?.(); this.udp?.close?.(); this.sock = this.udp = null; this.state = 'off'; }
  #tcp() {
    this.state = 'connecting'; let buf = '';
    const s = this.sock = net.connect({ host: this.cfg.host, port: +this.cfg.port });
    s.setEncoding('ascii'); s.setTimeout(15000);
    s.on('connect', () => { this.state = 'connected'; this.#emit({ status: 'connected' }); });
    s.on('data', d => { buf += d; const L = buf.split(/\r?\n/); buf = L.pop(); L.forEach(l => this.feed(l)); });
    s.on('timeout', () => s.destroy());
    s.on('error', () => {}); s.on('close', () => { if (this.sock !== s) return; this.state = 'retrying'; this.#emit({ status: 'retrying' }); this.retry = setTimeout(() => this.#tcp(), 3000); });
  }
  #udp() {
    const u = this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    u.on('message', m => String(m).split(/\r?\n/).forEach(l => this.feed(l)));
    u.on('error', () => { this.state = 'error'; this.#emit({ status: 'error' }); });
    u.bind(+this.cfg.udpPort, () => { this.state = 'listening'; this.#emit({ status: 'listening' }); });
  }
  // Merge sentences into one fix; RMC ends a cycle on most receivers
  feed(line) {
    const p = parseNmea(line); if (!p) return; this.lines++;
    this.cur = { ...(this.cur || {}), ...p, rx: Date.now() };
    if (line.slice(3, 6) === 'RMC' || line.slice(3, 6) === 'GGA') { if (this.cur.valid && isFinite(this.cur.lat)) { this.fix = this.cur; this.#emit({ fix: this.fix }); } else this.#emit({ status: 'no fix' }); }
  }
  status() { return { kind: this.cfg.kind, state: this.state, lines: this.lines, fix: this.fix }; }
  #emit(o) { const msg = `data: ${JSON.stringify(o)}\n\n`; for (const c of this.clients) try { c.enqueue(msg); } catch { this.clients.delete(c); } }
  stream() {
    let ctl; const enc = new TextEncoder();
    const rs = new ReadableStream({ start: c => { ctl = { enqueue: s => c.enqueue(enc.encode(s)) }; this.clients.add(ctl); ctl.enqueue(`data: ${JSON.stringify({ status: this.state, fix: this.fix })}\n\n`); },
      cancel: () => this.clients.delete(ctl) });
    return new Response(rs, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
  }
}
