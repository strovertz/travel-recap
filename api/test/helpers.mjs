// Shared test helpers: memory DB + dev auth, direct handler invocation.
process.env.AUTH_MODE = 'dev';
process.env.DB_MODE = 'memory';
process.env.LOG_SILENT = '1';
process.env.APP_URL = 'https://travel.example.test';
process.env.MAX_DOC_BYTES = '1000';
process.env.MAX_USER_BYTES = '2500';

export const { handler } = await import('../src/handler.mjs');
export const db = await import('../src/lib/db.mjs');
export const { outbox } = await import('../src/lib/mail.mjs');
export const { devObjects } = await import('../src/lib/storage.mjs');

export const U = {
  ana: 'dev:u1:ana@example.com:Ana',
  bruno: 'dev:u2:bruno@example.com:Bruno',
  carla: 'dev:u3:carla@example.com:Carla',
  dan: 'dev:u4:dan@example.com:Dan',
};

/** call(token, method, path, body, { raw, base64, headers }) -> { status, body, headers } */
export async function call(token, method, path, body, opts = {}) {
  let payload;
  if (opts.raw !== undefined) payload = opts.raw;
  else if (body !== undefined) payload = JSON.stringify(body);
  const event = {
    rawPath: path.startsWith('/api') || opts.noPrefix ? path : `/api${path.split('?')[0]}`,
    rawQueryString: path.includes('?') ? path.split('?')[1] : '',
    requestContext: { http: { method } },
    headers: { ...(token ? { 'X-Auth-Token': token } : {}), ...(opts.headers || {}) },
  };
  if (payload !== undefined) {
    event.body = opts.base64 ? Buffer.from(payload).toString('base64') : payload;
    event.isBase64Encoded = !!opts.base64;
  }
  const r = await handler(event);
  return { status: r.statusCode, headers: r.headers, body: r.body ? JSON.parse(r.body) : null };
}

export function reset() {
  db.resetMemory();
  outbox.length = 0;
  devObjects.clear();
}

/** Creates a trip owned by Ana with Bruno (editor) and Carla (viewer). Returns trip id. */
export async function setupTrip(name = 'Europa 2026') {
  const t = await call(U.ana, 'POST', '/trips', { name, startDate: '2026-06-01', endDate: '2026-06-20', currency: 'EUR' });
  if (t.status !== 201) throw new Error('setupTrip failed ' + JSON.stringify(t.body));
  for (const [tok, role] of [[U.bruno, 'editor'], [U.carla, 'viewer']]) {
    const inv = await call(U.ana, 'POST', `/trips/${t.body.id}/invites`, { role });
    const acc = await call(tok, 'POST', `/invites/${inv.body.token}/accept`);
    if (acc.status !== 200) throw new Error('accept failed');
  }
  return t.body.id;
}
