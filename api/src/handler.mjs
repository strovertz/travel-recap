// Lambda entry (function URL, payload v2). Path arrives with the `/api` prefix.
import { createRouter } from './lib/router.mjs';
import { authenticate } from './lib/auth.mjs';
import { HttpError } from './lib/errors.mjs';
import { logHash } from './lib/ids.mjs';
import * as me from './routes/me.mjs';
import * as trips from './routes/trips.mjs';
import * as members from './routes/members.mjs';
import * as items from './routes/items.mjs';
import * as tickets from './routes/tickets.mjs';
import * as documents from './routes/documents.mjs';
import * as account from './routes/account.mjs';

export const VERSION = process.env.APP_VERSION || '0.1.0';
const MAX_BODY_BYTES = 64 * 1024;

const router = createRouter();
router.get('/health', () => ({ ok: true, version: VERSION }), { public: true });
for (const mod of [me, account, documents, trips, members, items, tickets]) mod.register(router);
export { router };

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function respond(status, body) {
  if (status === 204 || body === null || body === undefined) return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
  return { statusCode: status, headers: { ...HEADERS }, body: JSON.stringify(body) };
}
const errorBody = (e) => ({ error: { code: e.code, message: e.message } });

function parseBody(event) {
  if (event.body === undefined || event.body === null || event.body === '') return undefined;
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64') : Buffer.from(String(event.body), 'utf8');
  if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large');
  const text = raw.toString('utf8').trim();
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'Body must be valid JSON'); }
}

export function stripPrefix(rawPath = '/') {
  let p = rawPath || '/';
  if (p === '/api' || p.startsWith('/api/')) p = p.slice(4) || '/';
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p;
}

function log(entry) {
  if (process.env.LOG_SILENT === '1') return;
  // Structured, no PII: route pattern (no params), status, duration, hashed sub.
  console.log(JSON.stringify({ level: entry.status >= 500 ? 'error' : 'info', ...entry }));
}

export async function handler(event = {}) {
  const started = Date.now();
  const method = (event.requestContext?.http?.method || event.httpMethod || 'GET').toUpperCase();
  const path = stripPrefix(event.rawPath ?? event.path);
  const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  let routeName = null;
  let identity = null;
  let res;
  let errInfo;
  try {
    const { route, params, pathMatched } = router.match(method, path);
    if (!route) throw new HttpError(404, pathMatched ? 'Method not allowed for this route' : 'Route not found');
    routeName = route.pattern;
    if (!route.public) identity = await authenticate(headers);
    const body = parseBody(event);
    const query = Object.fromEntries(new URLSearchParams(event.rawQueryString || ''));
    const out = await route.handler({ identity, params, body, query, method, path, headers });
    if (out && typeof out === 'object' && 'status' in out && 'body' in out && Object.keys(out).length === 2) res = respond(out.status, out.body);
    else res = respond(200, out);
  } catch (e) {
    if (e instanceof HttpError) {
      res = respond(e.status, errorBody(e));
      errInfo = e.code;
    } else {
      res = respond(500, { error: { code: 'internal', message: 'Internal error' } });
      errInfo = e?.name || 'Error';
      console.error(JSON.stringify({ level: 'error', route: routeName, error: e?.name, message: String(e?.message || '').slice(0, 300), stack: String(e?.stack || '').split('\n').slice(1, 4).join(' | ') }));
    }
  }
  log({ method, route: routeName || 'unmatched', status: res.statusCode, ms: Date.now() - started, user: logHash(identity?.sub), ...(errInfo ? { code: errInfo } : {}) });
  return res;
}
