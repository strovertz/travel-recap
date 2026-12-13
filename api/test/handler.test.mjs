import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, handler } from './helpers.mjs';

beforeEach(reset);

test('health is public and strips /api prefix', async () => {
  const r = await call(null, 'GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(typeof r.body.version, 'string');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.match(r.headers['content-type'], /application\/json/);
  const trailing = await call(null, 'GET', '/api/health/', undefined, { noPrefix: true });
  assert.equal(trailing.status, 200);
});

test('401 without or with invalid token', async () => {
  for (const tok of [null, 'garbage', 'dev:bad sub:a@b.c:x']) {
    const r = await call(tok, 'GET', '/me');
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'unauthorized');
  }
});

test('404 for unknown route and wrong method', async () => {
  let r = await call(U.ana, 'GET', '/nope');
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, 'not_found');
  r = await call(U.ana, 'PATCH', '/me');
  assert.equal(r.status, 404);
});

test('400 for invalid JSON and wrong shapes; base64 bodies decoded', async () => {
  let r = await call(U.ana, 'POST', '/trips', undefined, { raw: '{bad json' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'bad_request');
  r = await call(U.ana, 'POST', '/trips', [1, 2]);
  assert.equal(r.status, 400);
  r = await call(U.ana, 'POST', '/trips', { name: 'B64', startDate: '2026-01-01', endDate: '2026-01-02' }, { base64: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.name, 'B64');
});

test('413 for oversized bodies', async () => {
  const r = await call(U.ana, 'PUT', '/me', { name: 'x'.repeat(70000) });
  assert.equal(r.status, 413);
  assert.equal(r.body.error.code, 'too_large');
});

test('404 for malformed and unknown ids, 204 has empty body', async () => {
  let r = await call(U.ana, 'GET', '/trips/NOT-AN-ID');
  assert.equal(r.status, 404);
  r = await call(U.ana, 'GET', '/trips/aaaaaaaaaaaa');
  assert.equal(r.status, 404);
  const t = await call(U.ana, 'POST', '/trips', { name: 'T', startDate: '2026-01-01', endDate: '2026-01-02' });
  const raw = await handler({ rawPath: `/api/trips/${t.body.id}`, requestContext: { http: { method: 'DELETE' } }, headers: { 'x-auth-token': U.ana } });
  assert.equal(raw.statusCode, 204);
  assert.equal(raw.body, '');
});

test('500 maps to internal without leaking details', async () => {
  const orig = process.env.DB_MODE;
  process.env.DB_MODE = 'dynamo';
  const savedTable = process.env.TABLE_NAME;
  delete process.env.TABLE_NAME;
  const origErr = console.error; console.error = () => {};
  try {
    const r = await call(U.ana, 'GET', '/me');
    assert.equal(r.status, 500);
    assert.deepEqual(r.body, { error: { code: 'internal', message: 'Internal error' } });
  } finally {
    process.env.DB_MODE = orig; console.error = origErr;
    if (savedTable) process.env.TABLE_NAME = savedTable;
  }
});

test('logs contain no token, email or raw sub', async () => {
  const lines = [];
  const orig = console.log;
  process.env.LOG_SILENT = '0';
  console.log = (s) => lines.push(String(s));
  try {
    await call(U.ana, 'GET', '/me');
  } finally { console.log = orig; process.env.LOG_SILENT = '1'; }
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.route, '/me');
  assert.equal(entry.status, 200);
  assert.equal(typeof entry.ms, 'number');
  assert.match(entry.user, /^[0-9a-f]{12}$/);
  assert.ok(!lines[0].includes('ana@example.com') && !lines[0].includes('dev:') && !lines[0].includes('"u1"'));
});
