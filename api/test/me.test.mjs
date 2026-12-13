import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, setupTrip, db, devObjects } from './helpers.mjs';

beforeEach(reset);

test('GET /me creates the profile from the token', async () => {
  const r = await call(U.ana, 'GET', '/me');
  assert.deepEqual(r.body, {
    sub: 'u1', email: 'ana@example.com', name: 'Ana', lang: 'pt', currency: 'BRL', homeIata: '',
    reminders: { email: true, legDays: [1, 7], docDays: 30 }, storageBytes: 0,
  });
  const again = await call('dev:u1:ana.new@example.com:Other', 'GET', '/me');
  assert.equal(again.body.email, 'ana.new@example.com', 'email follows the token');
  assert.equal(again.body.name, 'Ana', 'name is user-managed');
});

test('PUT /me validates and merges', async () => {
  const r = await call(U.ana, 'PUT', '/me', { name: 'Ana B', lang: 'en', currency: 'eur', homeIata: 'gru', reminders: { email: false, legDays: [7, 1] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.currency, 'EUR');
  assert.equal(r.body.homeIata, 'GRU');
  assert.deepEqual(r.body.reminders, { email: false, legDays: [1, 7], docDays: 30 });
  assert.equal((await call(U.ana, 'PUT', '/me', { name: 'Only name' })).body.lang, 'en');
  for (const bad of [{ lang: 'es' }, { currency: 'EURO' }, { homeIata: 'GRUU' }, { name: '' }, { reminders: { legDays: [3] } }, { reminders: 'yes' }]) {
    assert.equal((await call(U.ana, 'PUT', '/me', bad)).status, 400, JSON.stringify(bad));
  }
});

test('GET /me/upcoming returns tickets and stays in the next 30 days', async () => {
  const id = await setupTrip();
  const l1 = await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  const l2 = await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'LIS', to: 'GRU', departAt: '2026-08-01T22:00' });
  await call(U.ana, 'PUT', `/trips/${id}/tickets/${l1.body.id}/u2`, { seat: '1A' });
  await call(U.ana, 'PUT', `/trips/${id}/tickets/${l2.body.id}/u2`, { seat: '1B' });
  await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'Hotel', checkIn: '2026-06-02', checkOut: '2026-06-05' });
  const r = await call(U.bruno, 'GET', '/me/upcoming?today=2026-05-20');
  assert.equal(r.status, 200);
  assert.equal(r.body.tickets.length, 1);
  assert.deepEqual(Object.keys(r.body.tickets[0]).sort(), ['leg', 'ticket', 'trip']);
  assert.equal(r.body.tickets[0].leg.id, l1.body.id);
  assert.equal(r.body.tickets[0].trip.role, 'editor');
  assert.equal(r.body.stays.length, 1);
  assert.equal(r.body.stays[0].stay.name, 'Hotel');
  assert.deepEqual((await call(U.bruno, 'GET', '/me/upcoming?today=2026-01-01')).body, { tickets: [], stays: [] });
});

test('GET /me/export includes profile, trip bundles and personal documents', async () => {
  const id = await setupTrip();
  await call(U.bruno, 'POST', '/me/documents', { kind: 'visa', title: 'Visto', contentType: 'image/png', size: 10 });
  await call(U.ana, 'POST', `/trips/${id}/documents`, { kind: 'other', title: 'Secret', contentType: 'image/png', size: 10, visibility: 'private' });
  const r = await call(U.bruno, 'GET', '/me/export');
  assert.equal(r.status, 200);
  assert.equal(r.body.profile.sub, 'u2');
  assert.equal(r.body.trips.length, 1);
  assert.equal(r.body.trips[0].trip.id, id);
  assert.equal(r.body.trips[0].members.length, 3);
  assert.equal(r.body.trips[0].documents.length, 0, 'other users private docs are not exported');
  assert.equal(r.body.documents.length, 1);
  assert.equal(r.body.documents[0].title, 'Visto');
});

test('DELETE /me: leaves trips, deletes solo trips, personal docs and profile', async () => {
  const shared = await setupTrip('Shared');
  const solo = (await call(U.ana, 'POST', '/trips', { name: 'Solo', startDate: '2026-01-01', endDate: '2026-01-02' })).body.id;
  const l = await call(U.ana, 'POST', `/trips/${shared}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  await call(U.ana, 'PUT', `/trips/${shared}/tickets/${l.body.id}/u1`, { seat: '1A' });
  await call(U.ana, 'PUT', `/trips/${shared}/tickets/${l.body.id}/u2`, { seat: '1B' });
  const soloDoc = await call(U.ana, 'POST', `/trips/${solo}/documents`, { kind: 'other', title: 'x', contentType: 'image/png', size: 10 });
  devObjects.set(`trips/${solo}/${soloDoc.body.document.id}`, { contentType: 'image/png', body: Buffer.alloc(10) });
  const pdoc = await call(U.ana, 'POST', '/me/documents', { kind: 'passport', title: 'P', contentType: 'image/png', size: 10 });
  devObjects.set(`users/u1/${pdoc.body.document.id}`, { contentType: 'image/png', body: Buffer.alloc(10) });

  assert.equal((await call(U.ana, 'DELETE', '/me')).status, 204);

  assert.equal(db.memoryItems().filter((x) => x.PK === `TRIP#${solo}`).length, 0, 'solo trip deleted');
  assert.equal(db.memoryItems().filter((x) => x.PK === 'USER#u1').length, 0, 'profile and personal docs deleted');
  assert.equal(db.memoryItems().filter((x) => x.GSI1PK === 'USER#u1').length, 0, 'memberships and tickets gone');
  assert.equal(devObjects.size, 0, 'files deleted');
  const b = await call(U.bruno, 'GET', `/trips/${shared}`);
  assert.equal(b.status, 200);
  assert.deepEqual(b.body.members.map((m) => [m.sub, m.role]), [['u2', 'owner'], ['u3', 'viewer']], 'editor promoted to owner');
  assert.deepEqual(b.body.tickets.map((t) => t.sub), ['u2']);
  assert.equal(b.body.legs.length, 1, 'shared trip content stays');
});
