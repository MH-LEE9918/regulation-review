// Runs the site on this PC without the Vercel CLI: node scripts/local-server.js  →  http://localhost:3000
// Same routing as on Vercel: middleware.js (access password, when ACCESS_PASSWORD is set), the api/ functions, public/.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import review from '../api/review.js';
import login from '../api/login.js';
import middleware from '../middleware.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const FUNCTIONS = { '/api/review': review, '/api/login': login };
const port = Number(process.env.PORT || 3000);

// A browser keeps at most 6 HTTP/1.1 requests open to one server, but 10 articles are reviewed at once. A review sent
// with X-Ticket is answered at once with a ticket (202); its result is fetched later with GET /api/review?ticket=…
const tickets = new Map();
function takeTicket(fn, req) {
  const id = crypto.randomUUID(), t = { status: 202, value: null, at: Date.now() };
  for (const [k, old] of tickets) if (old.status !== 202 && Date.now() - old.at > 600000) tickets.delete(k); // never collected
  tickets.set(id, t);
  const finish = (status, value) => { t.status = status; t.value = value; t.at = Date.now(); };
  const out = { code: 200, setHeader() {}, status(code) { out.code = code; return out; }, json(value) { finish(out.code, value); return out; } };
  Promise.resolve(fn(req, out)).catch(error => finish(500, { error: '서버 오류가 발생했습니다: ' + String(error?.message || error).slice(0, 200) }));
  return id;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const blocked = await middleware(new Request(url, { method: req.method, headers: req.headers }));
  if (blocked) {
    res.writeHead(blocked.status, Object.fromEntries(blocked.headers));
    return res.end(Buffer.from(await blocked.arrayBuffer()));
  }
  const fn = FUNCTIONS[url.pathname];
  if (fn) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = raw; }
    const shim = Object.assign(res, {
      status(code) { res.statusCode = code; return shim; },
      json(value) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(value)); return shim; },
    });
    req.headers['x-forwarded-proto'] = 'http';
    Object.assign(req, { body });
    if (fn === review && req.method === 'POST' && req.headers['x-ticket']) return shim.status(202).json({ ticket: takeTicket(fn, req) });
    const ticket = fn === review && req.method === 'GET' && url.searchParams.get('ticket');
    if (ticket) {
      res.setHeader('Cache-Control', 'no-store');
      const t = tickets.get(ticket);
      if (!t) return shim.status(404).json({ error: '검토 서버가 다시 시작되어 진행 중이던 검토가 사라졌습니다. 다시 검토해 주세요.' });
      if (t.status !== 202) tickets.delete(ticket);
      return shim.status(t.status).json(t.value || {});
    }
    return fn(req, shim);
  }
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!path.startsWith(root)) { res.statusCode = 403; return res.end(); }
  try {
    const data = await readFile(path);
    res.setHeader('Content-Type', TYPES[extname(path)] || 'application/octet-stream');
    res.end(data);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
