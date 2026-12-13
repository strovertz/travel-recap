import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, setupTrip, db } from './helpers.mjs';

beforeEach(reset);

test('create trip: validation, defaults, owner membership', async () => {
  assert.equal((await call(U.ana, 'POST', '/trips', { name: 'X' })).status, 400);
  assert.equal((await call(U.ana, 'POST', '/trips', { name: 'X', startDate: '2026-02-30', endDate: '2026-03-01' })).status, 400);
  assert.equal((await call(U.ana, 'POST', '/trips', { name: 'X', startDate: '2026-03-02', endDate: '2026-03-01' })).status, 400);
  assert.equal((await call(U.ana, 'POST', '/trips', { name: 'X', startDate: '2026-03-01', endDate: '2026-03-02', status: 'weird' })).status, 400);
  const r = await call(U.ana, 'POST', '/trips', { name: '  Japão ', startDate: '2026-03-01', endDate: '2026-03-10' });
  assert.equal(r.status, 201);
  assert.match(r.body.id, /^[a-z2-7]{12}$/);
  assert.equal(r.body.name, 'Japão');
  assert.equal(r.body.status, 'planning');
  assert.equal(r.body.currency, 'BRL', 'defaults to profile currency');
  assert.equal(r.body.role, 'owner');
  assert.equal(r.body.createdBy, 'u1');
  const m = await db.get({ PK: `TRIP#${r.body.id}`, SK: 'MEMBER#u1' });
  assert.equal(m.GSI1PK, 'USER#u1');
  assert.equal(m.GSI1SK, `TRIP#2026-03-01#${r.body.id}`);
  assert.equal(m.type, 'member');
});

test('list trips sorted by startDate desc with role', async () => {
  for (const [name, d] of [['A', '2025-01-01'], ['C', '2027-01-01'], ['B', '2026-01-01']]) {
    await call(U.ana, 'POST', '/trips', { name, startDate: d, endDate: d });
  }
  const r = await call(U.ana, 'GET', '/trips');
  assert.deepEqual(r.body.map((x) => x.name), ['C', 'B', 'A']);
  assert.ok(r.body.every((x) => x.role === 'owner'));
});

test('trip bundle shape and ordering', async () => {
  const id = await setupTrip();
  await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'LIS', to: 'MAD', departAt: '2026-06-05T10:00' });
  await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-03', title: 'B' });
  await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-02', title: 'A' });
  const r = await call(U.carla, 'GET', `/trips/${id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['activities', 'checklists', 'documents', 'expenses', 'legs', 'members', 'stays', 'tickets', 'trip']);
  assert.equal(r.body.trip.role, 'viewer');
  assert.deepEqual(r.body.legs.map((l) => l.from), ['GRU', 'LIS']);
  assert.deepEqual(r.body.activities.map((a) => a.title), ['A', 'B']);
  assert.deepEqual(r.body.members.map((m) => [m.sub, m.role]), [['u1', 'owner'], ['u2', 'editor'], ['u3', 'viewer']]);
  const m = r.body.members[0];
  assert.deepEqual(Object.keys(m).sort(), ['email', 'joinedAt', 'name', 'role', 'sub', 'tripId']);
  for (const l of r.body.legs) assert.ok(!('PK' in l) && !('SK' in l) && !('GSI2PK' in l));
});

test('owner updates trip; startDate change rewrites member index', async () => {
  const id = await setupTrip();
  const r = await call(U.ana, 'PUT', `/trips/${id}`, { startDate: '2026-05-30', status: 'booked' });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Europa 2026');
  assert.equal(r.body.status, 'booked');
  for (const sub of ['u1', 'u2', 'u3']) {
    const m = await db.get({ PK: `TRIP#${id}`, SK: `MEMBER#${sub}` });
    assert.equal(m.GSI1SK, `TRIP#2026-05-30#${id}`);
  }
  assert.equal((await call(U.ana, 'PUT', `/trips/${id}`, { endDate: '2020-01-01' })).status, 400);
  assert.equal((await call(U.ana, 'PUT', `/trips/${id}`, { name: 'n'.repeat(121) })).status, 400);
});

test('delete trip removes all items', async () => {
  const id = await setupTrip();
  await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  assert.equal((await call(U.ana, 'DELETE', `/trips/${id}`)).status, 204);
  assert.equal(db.memoryItems().filter((x) => x.PK === `TRIP#${id}`).length, 0);
  assert.deepEqual((await call(U.bruno, 'GET', '/trips')).body, []);
});
