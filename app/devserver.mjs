// Serve the app in a normal browser for development: http://localhost:5178
import http from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './server.mjs';
const root = dirname(fileURLToPath(import.meta.url)), port = +process.env.PORT || 5178;
const app = createServer({ root, pack: join(root, 'pack'), data: process.env.LOHPATH_DATA || join(root, '.devdata') });
http.createServer(async (req, res) => {
  const body = ['POST', 'PUT'].includes(req.method) ? await new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); }) : undefined;
  let u = req.url; if (u === '/' || u.startsWith('/?') || u.startsWith('/#')) u = '/dist/index.html'; else if (!/^\/(pack|tiles|api|dist)\//.test(u)) u = '/dist' + u;
  const r = await app.handle(new Request(`http://x${u}`, { method: req.method, body, headers: req.headers }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  if (!r.body) return res.end();
  const rd = r.body.getReader(); req.on('close', () => rd.cancel().catch(() => {}));
  for (;;) { const { done, value } = await rd.read(); if (done) break; res.write(value); } res.end();
}).listen(port, () => console.log(`Lohpath dev server on http://localhost:${port}`));
