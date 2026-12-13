import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, setupTrip } from './helpers.mjs';

let tripId;
beforeEach(async () => { reset(); tripId = await setupTrip(); });

const leg = { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' };

test('viewer reads but cannot write items', async () => {
  assert.equal((await call(U.carla, 'GET', `/trips/${tripId}`)).status, 200);
  const r = await call(U.carla, 'POST', `/trips/${tripId}/legs`, leg);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'forbidden');
  const ok = await call(U.bruno, 'POST', `/trips/${tripId}/legs`, leg);
  assert.equal(ok.status, 201);
  assert.equal((await call(U.carla, 'PUT', `/trips/${tripId}/legs/${ok.body.id}`, { notes: 'x' })).status, 403);
  assert.equal((await call(U.carla, 'DELETE', `/trips/${tripId}/legs/${ok.body.id}`)).status, 403);
});

test('editor writes items but owner-only actions are forbidden', async () => {
  for (const kind of ['stays', 'activities']) {
    const body = kind === 'stays' ? { name: 'H', checkIn: '2026-06-02', checkOut: '2026-06-03' } : { date: '2026-06-02', title: 'A' };
    assert.equal((await call(U.bruno, 'POST', `/trips/${tripId}/${kind}`, body)).status, 201);
  }
  assert.equal((await call(U.bruno, 'PUT', `/trips/${tripId}`, { name: 'Hack' })).status, 403);
  assert.equal((await call(U.bruno, 'DELETE', `/trips/${tripId}`)).status, 403);
  assert.equal((await call(U.bruno, 'POST', `/trips/${tripId}/invites`, { role: 'viewer' })).status, 403);
  assert.equal((await call(U.bruno, 'PUT', `/trips/${tripId}/members/u3`, { role: 'editor' })).status, 403);
  assert.equal((await call(U.bruno, 'DELETE', `/trips/${tripId}/members/u3`)).status, 403);
});

test('non-members get 404', async () => {
  assert.equal((await call(U.dan, 'GET', `/trips/${tripId}`)).status, 404);
  assert.equal((await call(U.dan, 'POST', `/trips/${tripId}/legs`, leg)).status, 404);
  assert.deepEqual((await call(U.dan, 'GET', '/trips')).body, []);
});

test('owner manages roles; last owner cannot be demoted or leave', async () => {
  let r = await call(U.ana, 'PUT', `/trips/${tripId}/members/u3`, { role: 'editor' });
  assert.equal(r.status, 200);
  assert.equal(r.body.role, 'editor');
  assert.equal((await call(U.carla, 'POST', `/trips/${tripId}/legs`, leg)).status, 201);
  assert.equal((await call(U.ana, 'PUT', `/trips/${tripId}/members/u3`, { role: 'boss' })).status, 400);
  assert.equal((await call(U.ana, 'PUT', `/trips/${tripId}/members/u9`, { role: 'viewer' })).status, 404);

  r = await call(U.ana, 'PUT', `/trips/${tripId}/members/u1`, { role: 'editor' });
  assert.equal(r.status, 409);
  r = await call(U.ana, 'DELETE', `/trips/${tripId}/members/u1`);
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'conflict');

  // Promote Bruno, then Ana can leave.
  assert.equal((await call(U.ana, 'PUT', `/trips/${tripId}/members/u2`, { role: 'owner' })).status, 200);
  assert.equal((await call(U.ana, 'DELETE', `/trips/${tripId}/members/u1`)).status, 204);
  assert.equal((await call(U.ana, 'GET', `/trips/${tripId}`)).status, 404);
  const b = await call(U.bruno, 'GET', `/trips/${tripId}`);
  assert.deepEqual(b.body.members.map((m) => m.sub).sort(), ['u2', 'u3']);
});

test('any member can leave; owner removes others', async () => {
  assert.equal((await call(U.carla, 'DELETE', `/trips/${tripId}/members/u3`)).status, 204);
  assert.equal((await call(U.carla, 'GET', `/trips/${tripId}`)).status, 404);
  assert.equal((await call(U.ana, 'DELETE', `/trips/${tripId}/members/u2`)).status, 204);
  assert.equal((await call(U.ana, 'GET', `/trips/${tripId}`)).body.members.length, 1);
  assert.equal((await call(U.ana, 'DELETE', `/trips/${tripId}/members/u2`)).status, 404);
});

test('tickets: viewer manages only own, editor any', async () => {
  const l = await call(U.ana, 'POST', `/trips/${tripId}/legs`, leg);
  const base = `/trips/${tripId}/tickets/${l.body.id}`;
  let r = await call(U.carla, 'PUT', `${base}/u3`, { seat: '12A', price: 100.5 });
  assert.equal(r.status, 200);
  assert.equal(r.body.currency, 'EUR');
  assert.equal((await call(U.carla, 'PUT', `${base}/u2`, { seat: '1A' })).status, 403);
  assert.equal((await call(U.bruno, 'PUT', `${base}/u3`, { cabin: 'business' })).body.seat, '12A', 'partial update keeps fields');
  assert.equal((await call(U.bruno, 'PUT', `${base}/u4`, { seat: '1A' })).status, 400, 'non-member');
  assert.equal((await call(U.bruno, 'PUT', `/trips/${tripId}/tickets/aaaaaaaaaaaa/u2`, {})).status, 404);
  assert.equal((await call(U.carla, 'DELETE', `${base}/u2`)).status, 403);
  assert.equal((await call(U.carla, 'DELETE', `${base}/u3`)).status, 204);
  assert.equal((await call(U.carla, 'DELETE', `${base}/u3`)).status, 404);
});

test('checklists: owner of a personal list or editor+', async () => {
  // Viewer can create/edit a personal checklist, not a trip one.
  assert.equal((await call(U.carla, 'POST', `/trips/${tripId}/checklists`, { title: 'Trip', owner: null })).status, 403);
  const mine = await call(U.carla, 'POST', `/trips/${tripId}/checklists`, { title: 'Minha mala', owner: 'u3', items: [{ text: 'Meias' }] });
  assert.equal(mine.status, 201);
  assert.match(mine.body.items[0].id, /^[a-z2-7]{12}$/);
  const it = mine.body.items[0];
  const upd = await call(U.carla, 'PUT', `/trips/${tripId}/checklists/${mine.body.id}`, { items: [{ ...it, done: true }] });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.items[0].doneBy, 'u3');
  assert.equal((await call(U.carla, 'PUT', `/trips/${tripId}/checklists/${mine.body.id}`, { owner: null })).status, 403);
  const trip = await call(U.bruno, 'POST', `/trips/${tripId}/checklists`, { title: 'Trip list' });
  assert.equal((await call(U.carla, 'PUT', `/trips/${tripId}/checklists/${trip.body.id}`, { title: 'x' })).status, 403);
  assert.equal((await call(U.carla, 'DELETE', `/trips/${tripId}/checklists/${trip.body.id}`)).status, 403);
  assert.equal((await call(U.bruno, 'PUT', `/trips/${tripId}/checklists/${mine.body.id}`, { title: 'Editor edit' })).status, 200);
  assert.equal((await call(U.carla, 'DELETE', `/trips/${tripId}/checklists/${mine.body.id}`)).status, 204);
  const tooMany = Array.from({ length: 51 }, (_, i) => ({ text: `i${i}` }));
  assert.equal((await call(U.bruno, 'POST', `/trips/${tripId}/checklists`, { title: 'big', items: tooMany })).status, 400);
});
