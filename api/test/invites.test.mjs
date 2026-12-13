import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { call, reset, U, db, outbox } from './helpers.mjs';

let id;
beforeEach(async () => {
  reset();
  id = (await call(U.ana, 'POST', '/trips', { name: 'Europa 2026', startDate: '2026-06-01', endDate: '2026-06-20' })).body.id;
});

test('create → get → accept (idempotent) with hashed storage', async () => {
  const inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'editor' });
  assert.equal(inv.status, 201);
  assert.match(inv.body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(inv.body.url, `https://travel.example.test/#/invite/${inv.body.token}`);
  assert.equal(inv.body.role, 'editor');
  assert.equal(inv.body.email, null);
  const days = (Date.parse(inv.body.expiresAt) - Date.now()) / 86400e3;
  assert.ok(days > 6.99 && days <= 7);
  assert.equal(outbox.length, 0);

  const hash = createHash('sha256').update(inv.body.token).digest('hex');
  const stored = await db.get({ PK: `INVITE#${hash}`, SK: 'INVITE' });
  assert.ok(stored);
  assert.equal(stored.type, 'invite');
  assert.ok(Number.isInteger(stored.ttl));
  assert.ok(!JSON.stringify(db.memoryItems()).includes(inv.body.token), 'raw token never stored');

  const g = await call(U.bruno, 'GET', `/invites/${inv.body.token}`);
  assert.deepEqual(g.body, { tripName: 'Europa 2026', role: 'editor', invitedBy: 'Ana' });

  const a1 = await call(U.bruno, 'POST', `/invites/${inv.body.token}/accept`);
  assert.deepEqual(a1.body, { tripId: id });
  const a2 = await call(U.bruno, 'POST', `/invites/${inv.body.token}/accept`);
  assert.deepEqual(a2.body, { tripId: id }, 'idempotent for the same user');
  assert.equal((await call(U.bruno, 'GET', `/trips/${id}`)).body.trip.role, 'editor');
  // Consumed: nobody else can use it, GET no longer works.
  assert.equal((await call(U.carla, 'POST', `/invites/${inv.body.token}/accept`)).status, 404);
  assert.equal((await call(U.carla, 'GET', `/invites/${inv.body.token}`)).status, 404);
});

test('accepting when already a member keeps the current role', async () => {
  const inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer' });
  assert.equal((await call(U.ana, 'POST', `/invites/${inv.body.token}/accept`)).body.tripId, id);
  assert.equal((await call(U.ana, 'GET', `/trips/${id}`)).body.trip.role, 'owner');
});

test('invite email is sent in the inviter language', async () => {
  let inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer', email: 'Bruno@Example.com' });
  assert.equal(inv.body.email, 'bruno@example.com');
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, 'bruno@example.com');
  assert.match(outbox[0].subject, /convidou/);
  assert.ok(outbox[0].text.includes(inv.body.url));
  assert.ok(outbox[0].html.includes('Aceitar convite'));
  await call(U.ana, 'PUT', '/me', { lang: 'en' });
  inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer', email: 'carla@example.com' });
  assert.match(outbox[1].subject, /invited you/);
});

test('invalid inputs', async () => {
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'admin' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer', email: 'nope' })).status, 400);
  assert.equal((await call(U.bruno, 'GET', '/invites/short')).status, 404);
  assert.equal((await call(U.bruno, 'GET', `/invites/${'a'.repeat(43)}`)).status, 404);
  assert.equal((await call(null, 'GET', `/invites/${'a'.repeat(43)}`)).status, 401);
});

test('expired invites are rejected', async () => {
  const inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'editor' });
  const hash = createHash('sha256').update(inv.body.token).digest('hex');
  const item = await db.get({ PK: `INVITE#${hash}`, SK: 'INVITE' });
  await db.put({ ...item, expiresAt: new Date(Date.now() - 1000).toISOString() });
  assert.equal((await call(U.bruno, 'GET', `/invites/${inv.body.token}`)).status, 404);
  assert.equal((await call(U.bruno, 'POST', `/invites/${inv.body.token}/accept`)).status, 404);
  assert.equal((await call(U.bruno, 'GET', `/trips/${id}`)).status, 404);
});

test('member limit of 20', async () => {
  for (let i = 0; i < 19; i++) {
    const inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer' });
    assert.equal((await call(`dev:x${i}:x${i}@example.com:X`, 'POST', `/invites/${inv.body.token}/accept`)).status, 200);
  }
  const inv = await call(U.ana, 'POST', `/trips/${id}/invites`, { role: 'viewer' });
  assert.equal((await call(U.bruno, 'POST', `/invites/${inv.body.token}/accept`)).status, 409);
});
