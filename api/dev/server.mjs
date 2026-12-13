// Local dev server (no dependencies): web app, recap, dev config, API (memory DB, dev auth)
// and a fake upload endpoint. Usage: node dev/server.mjs [--seed]   (PORT, default 8787)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 8787;
process.env.AUTH_MODE = 'dev';
process.env.DB_MODE = 'memory';
process.env.APP_URL ||= `http://localhost:${PORT}`;
process.env.SES_FROM ||= 'travel@localhost';

const { handler } = await import('../src/handler.mjs');
const { devObjects } = await import('../src/lib/storage.mjs');
const { outbox } = await import('../src/lib/mail.mjs');
const { seed } = await import('./seed.mjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const WEB = path.join(REPO, 'web');
const MAX_UPLOAD = Number(process.env.MAX_DOC_BYTES) || 10485760;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.geojson': 'application/geo+json', '.csv': 'text/csv; charset=utf-8', '.map': 'application/json',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8' });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Serves a file under `root` (no traversal); directories fall back to index.html. */
async function serveFile(res, root, rel) {
  let file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  if (file !== root && !file.startsWith(root + path.sep)) return send(res, 403, 'Forbidden');
  try {
    let st = await stat(file);
    if (st.isDirectory()) { file = path.join(file, 'index.html'); st = await stat(file); }
    const body = await readFile(file);
    return send(res, 200, body, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  } catch {
    return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
  }
}

async function api(req, res, url) {
  const body = ['GET', 'HEAD'].includes(req.method) ? Buffer.alloc(0) : await readBody(req, 256 * 1024);
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v;
  const event = {
    version: '2.0', rawPath: url.pathname, rawQueryString: url.search.slice(1), headers,
    requestContext: { http: { method: req.method, path: url.pathname, sourceIp: req.socket.remoteAddress } },
    body: body.length ? body.toString('base64') : undefined, isBase64Encoded: body.length > 0,
  };
  const r = await handler(event);
  send(res, r.statusCode, r.isBase64Encoded ? Buffer.from(r.body, 'base64') : r.body, r.headers || {});
}

async function devUpload(req, res, url) {
  let key;
  try { key = decodeURIComponent(url.pathname.slice('/dev-upload/'.length)); } catch { return send(res, 400, 'Bad key'); }
  if (!/^(trips|users)\/[A-Za-z0-9_-]+\/[a-z2-7]{12}$/.test(key)) return send(res, 400, 'Bad key');
  if (req.method === 'PUT') {
    const body = await readBody(req, MAX_UPLOAD);
    devObjects.set(key, { contentType: req.headers['content-type'] || 'application/octet-stream', body });
    return send(res, 200, '');
  }
  if (req.method === 'GET') {
    const o = devObjects.get(key);
    if (!o) return send(res, 404, 'Not found');
    return send(res, 200, o.body, { 'content-type': o.contentType });
  }
  return send(res, 405, 'Method not allowed');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const p = url.pathname;
    if (p === '/api' || p.startsWith('/api/')) return await api(req, res, url);
    if (p.startsWith('/dev-upload/')) return await devUpload(req, res, url);
    if (p === '/config.json') return json(res, 200, { apiBase: '/api', auth: { mode: 'dev' } });
    if (p === '/dev/seed' && req.method === 'POST') return json(res, 200, await seed(handler));
    if (p === '/dev/outbox' && req.method === 'GET') return json(res, 200, outbox);
    if (p === '/recap') return send(res, 302, '', { location: '/recap/' });
    if (p.startsWith('/recap/')) {
      const rel = p.slice('/recap/'.length);
      if (rel === '' || rel === 'index.html') return await serveFile(res, REPO, 'index.html');
      if (/^(data|brand)\//.test(rel)) return await serveFile(res, REPO, rel);
      return send(res, 404, 'Not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveFile(res, WEB, decodeURIComponent(p));
  } catch (e) {
    if (e?.status === 413) return send(res, 413, 'Too large');
    console.error('dev server error', e?.message);
    if (!res.headersSent) send(res, 500, 'Internal error');
  }
});

server.listen(PORT, async () => {
  console.log(`travel dev server on http://localhost:${PORT}  (web: /, recap: /recap/, api: /api)`);
  if (process.argv.includes('--seed')) {
    const r = await seed(handler);
    console.log(`seeded trip ${r.tripId} — sign in with token dev:u1:ana@example.com:Ana (also u2 Bruno, u3 Carla)`);
  }
});
