import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, setupTrip, db } from './helpers.mjs';

let id;
beforeEach(async () => { reset(); id = await setupTrip(); });

test('leg CRUD with validation and normalization', async () => {
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01 22:00' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00', mode: 'rocket' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00', notes: 'x'.repeat(1001) })).status, 400);
  const r = await call(U.ana, 'POST', `/trips/${id}/legs`, { id: 'ignored00000', from: 'gru', to: 'Lisboa', departAt: '2026-06-01T22:00', fromTz: 'America/Sao_Paulo', pnr: 'ABC123', notes: 'linha 1\nlinha 2' });
  assert.equal(r.status, 201);
  assert.notEqual(r.body.id, 'ignored00000');
  assert.equal(r.body.from, 'GRU');
  assert.equal(r.body.to, 'Lisboa');
  assert.equal(r.body.mode, 'flight');
  const u = await call(U.bruno, 'PUT', `/trips/${id}/legs/${r.body.id}`, { carrier: 'TAP' });
  assert.equal(u.status, 200);
  assert.equal(u.body.carrier, 'TAP');
  assert.equal(u.body.pnr, 'ABC123');
  assert.equal((await call(U.bruno, 'PUT', `/trips/${id}/legs/aaaaaaaaaaaa`, { carrier: 'X' })).status, 404);
  assert.equal((await call(U.bruno, 'DELETE', `/trips/${id}/legs/${r.body.id}`)).status, 204);
  assert.equal((await call(U.bruno, 'DELETE', `/trips/${id}/legs/${r.body.id}`)).status, 404);
});

test('changing a date moves the SK atomically (activity, stay, leg + tickets)', async () => {
  const a = await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-02', title: 'Museu' });
  const moved = await call(U.ana, 'PUT', `/trips/${id}/activities/${a.body.id}`, { date: '2026-06-04' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.id, a.body.id);
  assert.equal(await db.get({ PK: `TRIP#${id}`, SK: `ACT#2026-06-02#${a.body.id}` }), null);
  assert.ok(await db.get({ PK: `TRIP#${id}`, SK: `ACT#2026-06-04#${a.body.id}` }));

  const s = await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'Hotel', checkIn: '2026-06-02', checkOut: '2026-06-05' });
  const s2 = await call(U.ana, 'PUT', `/trips/${id}/stays/${s.body.id}`, { checkIn: '2026-06-03' });
  const stayItem = await db.get({ PK: `TRIP#${id}`, SK: `STAY#2026-06-03#${s.body.id}` });
  assert.equal(s2.status, 200);
  assert.equal(stayItem.GSI2PK, 'DAY#2026-06-03');
  assert.equal((await db.query({ pk: `TRIP#${id}`, skBeginsWith: 'STAY#' })).length, 1);
  assert.equal((await call(U.ana, 'PUT', `/trips/${id}/stays/${s.body.id}`, { checkOut: '2026-06-01' })).status, 400);

  const l = await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  await call(U.ana, 'PUT', `/trips/${id}/tickets/${l.body.id}/u2`, { seat: '1A' });
  await call(U.ana, 'PUT', `/trips/${id}/legs/${l.body.id}`, { departAt: '2026-06-02T08:00' });
  const legItem = await db.get({ PK: `TRIP#${id}`, SK: `LEG#2026-06-02T08:00#${l.body.id}` });
  assert.equal(legItem.GSI2PK, 'DAY#2026-06-02');
  const tk = await db.get({ PK: `TRIP#${id}`, SK: `TICKET#${l.body.id}#u2` });
  assert.equal(tk.GSI1SK, `TICKET#2026-06-02T08:00#${id}`);
  assert.equal(tk.seat, '1A');
});

test('deleting a leg deletes its tickets only', async () => {
  const l1 = await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'GRU', to: 'LIS', departAt: '2026-06-01T22:00' });
  const l2 = await call(U.ana, 'POST', `/trips/${id}/legs`, { from: 'LIS', to: 'MAD', departAt: '2026-06-05T10:00' });
  for (const sub of ['u1', 'u2', 'u3']) {
    await call(U.ana, 'PUT', `/trips/${id}/tickets/${l1.body.id}/${sub}`, { seat: '1A' });
    await call(U.ana, 'PUT', `/trips/${id}/tickets/${l2.body.id}/${sub}`, { seat: '2A' });
  }
  assert.equal((await call(U.ana, 'GET', `/trips/${id}`)).body.tickets.length, 6);
  assert.equal((await call(U.bruno, 'DELETE', `/trips/${id}/legs/${l1.body.id}`)).status, 204);
  const b = await call(U.ana, 'GET', `/trips/${id}`);
  assert.equal(b.body.tickets.length, 3);
  assert.ok(b.body.tickets.every((t) => t.legId === l2.body.id));
  assert.equal((await db.query({ index: 'GSI1', pk: 'USER#u2', skBeginsWith: 'TICKET#' })).length, 1);
});

test('expense split validation', async () => {
  const base = { date: '2026-06-02', title: 'Jantar', amount: 100, paidBy: 'u1' };
  const ok = await call(U.ana, 'POST', `/trips/${id}/expenses`, { ...base, split: [{ sub: 'u1', amount: 33.33 }, { sub: 'u2', amount: 33.33 }, { sub: 'u3', amount: 33.34 }] });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.currency, 'EUR', 'defaults to trip currency');
  const tolerance = await call(U.ana, 'POST', `/trips/${id}/expenses`, { ...base, split: [{ sub: 'u1', amount: 33.33 }, { sub: 'u2', amount: 33.33 }, { sub: 'u3', amount: 33.33 }] });
  assert.equal(tolerance.status, 201, '0.01 tolerance');
  const cases = [
    { ...base, split: [{ sub: 'u1', amount: 50 }, { sub: 'u2', amount: 40 }] },
    { ...base, split: [] },
    { ...base },
    { ...base, split: [{ sub: 'u1', amount: 50 }, { sub: 'u1', amount: 50 }] },
    { ...base, split: [{ sub: 'u1', amount: 50 }, { sub: 'u9', amount: 50 }] },
    { ...base, paidBy: 'u9', split: [{ sub: 'u1', amount: 100 }] },
    { ...base, amount: 10.001, split: [{ sub: 'u1', amount: 10 }] },
    { ...base, amount: -5, split: [{ sub: 'u1', amount: -5 }] },
    { ...base, currency: 'euro', split: [{ sub: 'u1', amount: 100 }] },
  ];
  for (const c of cases) assert.equal((await call(U.ana, 'POST', `/trips/${id}/expenses`, c)).status, 400, JSON.stringify(c));
  const u = await call(U.ana, 'PUT', `/trips/${id}/expenses/${ok.body.id}`, { amount: 90 });
  assert.equal(u.status, 400, 'update re-validates split sum');
});

test('stays and activities field validation', async () => {
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'H', checkIn: '2026-06-02', checkOut: '2026-06-03', lat: 91, lon: 0 })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'H', checkIn: '2026-06-02', checkOut: '2026-06-03', lat: 10 })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'H', checkIn: '2026-06-02', checkOut: '2026-06-03', rooms: [{ name: 'r', members: ['u9'] }] })).status, 400);
  const s = await call(U.ana, 'POST', `/trips/${id}/stays`, { name: 'H', checkIn: '2026-06-02', checkOut: '2026-06-03', rooms: [{ name: '101', members: ['u1', 'u2'] }], price: 300 });
  assert.equal(s.status, 201);
  assert.equal(s.body.currency, 'EUR');
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-02', title: 'X', link: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-02', title: 'X', time: '25:00' })).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/activities`, { date: '2026-06-02', title: 'X', time: '09:30', link: 'https://example.com' })).status, 201);
});
