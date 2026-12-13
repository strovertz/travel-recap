import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reset, db } from './helpers.mjs';
import { parseDevToken } from '../src/lib/auth.mjs';
import { newId, isId, newToken, TOKEN_RE } from '../src/lib/ids.mjs';
import * as keys from '../src/lib/keys.mjs';
import { validate, t, isDate, isDateTime } from '../src/lib/validate.mjs';
import { createRouter } from '../src/lib/router.mjs';

test('parseDevToken', () => {
  assert.deepEqual(parseDevToken('dev:u1:Ana@Example.com:Ana Maria'), { sub: 'u1', email: 'ana@example.com', name: 'Ana Maria', username: 'u1' });
  assert.equal(parseDevToken('dev:u1:a@b.c:Name: with colon').name, 'Name: with colon');
  assert.equal(parseDevToken('dev:u1:a@b.c:').name, 'a');
  assert.equal(parseDevToken('dev:u1:notanemail:X'), null);
  assert.equal(parseDevToken('dev::a@b.c:X'), null);
  assert.equal(parseDevToken('dev:../x:a@b.c:X'), null);
  assert.equal(parseDevToken('eyJhbGciOi.x.y'), null);
  assert.equal(parseDevToken(undefined), null);
});

test('ids and tokens', () => {
  const ids = new Set(Array.from({ length: 500 }, newId));
  assert.equal(ids.size, 500);
  for (const id of ids) assert.ok(isId(id), id);
  assert.match(newToken(), TOKEN_RE);
});

test('key builders follow the contract', () => {
  assert.deepEqual(keys.memberKeys('t1', 'u1', '2026-06-01'), { PK: 'TRIP#t1', SK: 'MEMBER#u1', GSI1PK: 'USER#u1', GSI1SK: 'TRIP#2026-06-01#t1' });
  assert.deepEqual(keys.legKeys('t1', 'l1', '2026-06-01T10:00'), { PK: 'TRIP#t1', SK: 'LEG#2026-06-01T10:00#l1', GSI2PK: 'DAY#2026-06-01', GSI2SK: 'TRIP#t1#LEG#l1' });
  assert.deepEqual(keys.ticketKeys('t1', 'l1', 'u1', '2026-06-01T10:00'), { PK: 'TRIP#t1', SK: 'TICKET#l1#u1', GSI1PK: 'USER#u1', GSI1SK: 'TICKET#2026-06-01T10:00#t1' });
  assert.deepEqual(keys.stayKeys('t1', 's1', '2026-06-02'), { PK: 'TRIP#t1', SK: 'STAY#2026-06-02#s1', GSI2PK: 'DAY#2026-06-02', GSI2SK: 'TRIP#t1#STAY#s1' });
  assert.equal(keys.activityKeys('t1', 'a1', '2026-06-03').SK, 'ACT#2026-06-03#a1');
  assert.equal(keys.expenseKeys('t1', 'e1', '2026-06-03').SK, 'EXP#2026-06-03#e1');
  assert.equal(keys.checklistKeys('t1', 'c1').SK, 'CHK#c1');
  assert.deepEqual(keys.tripDocKeys('t1', 'd1', '2026-03-31'), { PK: 'TRIP#t1', SK: 'DOC#d1', GSI2PK: 'DAY#2026-03-01', GSI2SK: 'TRIP#t1#DOC#d1' });
  assert.deepEqual(keys.tripDocKeys('t1', 'd1', null), { PK: 'TRIP#t1', SK: 'DOC#d1' });
  assert.equal(keys.userDocKeys('u1', 'd1', '2027-01-15').GSI2SK, 'USER#u1#DOC#d1');
  assert.deepEqual(keys.inviteKey('abc'), { PK: 'INVITE#abc', SK: 'INVITE' });
  assert.deepEqual(keys.reminderKey('u1', '2026-06-01'), { PK: 'USER#u1', SK: 'REMINDER#2026-06-01#u1' });
  assert.equal(keys.addDays('2026-03-01', -1), '2026-02-28');
});

test('validator', () => {
  assert.ok(isDate('2024-02-29'));
  assert.ok(!isDate('2023-02-29'));
  assert.ok(isDateTime('2026-01-01T23:59'));
  assert.ok(!isDateTime('2026-01-01T24:00'));
  const schema = { name: t.str({ required: true }), n: t.money(), tags: t.arr(t.str(), { max: 2, default: [] }), c: t.currency() };
  assert.deepEqual(validate(schema, { name: ' x ', n: 1.5, extra: 1, c: 'eur' }), { name: 'x', n: 1.5, tags: [], c: 'EUR' });
  assert.throws(() => validate(schema, { name: '' }), { status: 400 });
  assert.throws(() => validate(schema, { name: 'a'.repeat(121) }), { status: 400 });
  assert.throws(() => validate(schema, { name: 'a', n: 1.234 }), /2 decimals/);
  assert.throws(() => validate(schema, { name: 'a', tags: ['a', 'b', 'c'] }), /at most 2/);
  assert.throws(() => validate(schema, { name: 'a\u0000' }), /invalid characters/);
  assert.throws(() => validate(schema, []), { status: 400 });
  assert.deepEqual(validate(schema, { c: 'usd' }, { partial: true }), { c: 'USD' });
});

test('router matches params and reports method mismatch', () => {
  const r = createRouter();
  r.get('/trips/:id/members/:sub', () => 1);
  const m = r.match('GET', '/trips/abc/members/u%201');
  assert.deepEqual(m.params, { id: 'abc', sub: 'u 1' });
  assert.equal(r.match('POST', '/trips/abc/members/u1').pathMatched, true);
  assert.equal(r.match('GET', '/nope').route, null);
});

test('memory db: query, GSI, transactions, conditions, increment, update', async () => {
  reset();
  await db.put({ PK: 'A', SK: 'LEG#2', GSI1PK: 'G', GSI1SK: 'x2', v: 2 });
  await db.put({ PK: 'A', SK: 'LEG#1', GSI1PK: 'G', GSI1SK: 'x1', v: 1 });
  await db.put({ PK: 'A', SK: 'STAY#1', GSI2PK: 'D', GSI2SK: 's' });
  assert.deepEqual((await db.query({ pk: 'A', skBeginsWith: 'LEG#' })).map((x) => x.v), [1, 2]);
  assert.deepEqual((await db.query({ pk: 'A', skBeginsWith: 'LEG#', forward: false, limit: 1 })).map((x) => x.v), [2]);
  assert.equal((await db.query({ index: 'GSI1', pk: 'G' })).length, 2);
  assert.equal((await db.query({ index: 'GSI1', pk: 'G', skBetween: ['x2', 'x9'] })).length, 1);
  assert.equal((await db.query({ index: 'GSI2', pk: 'D' }))[0].SK, 'STAY#1');
  assert.equal(await db.putIfNotExists({ PK: 'A', SK: 'LEG#1' }), false);
  assert.equal(await db.putIfNotExists({ PK: 'R', SK: 'X' }), true);
  await assert.rejects(db.transactWrite([{ delete: { PK: 'A', SK: 'LEG#1' } }, { put: { PK: 'A', SK: 'LEG#2' }, ifNotExists: true }]), db.ConditionFailedError);
  assert.ok(await db.get({ PK: 'A', SK: 'LEG#1' }), 'transaction must be atomic');
  await db.transactWrite([{ delete: { PK: 'A', SK: 'LEG#1' } }, { put: { PK: 'A', SK: 'LEG#3' } }]);
  assert.equal(await db.get({ PK: 'A', SK: 'LEG#1' }), null);
  await db.put({ PK: 'P', SK: 'PROFILE', n: 0 });
  assert.equal(await db.increment({ PK: 'P', SK: 'PROFILE' }, 'n', 5, { max: 10 }), 5);
  await assert.rejects(db.increment({ PK: 'P', SK: 'PROFILE' }, 'n', 6, { max: 10 }), db.ConditionFailedError);
  assert.equal(await db.increment({ PK: 'P', SK: 'PROFILE' }, 'n', -2), 3);
  assert.equal((await db.update({ PK: 'P', SK: 'PROFILE' }, { name: 'x' })).n, 3);
  await assert.rejects(db.update({ PK: 'nope', SK: 'x' }, { a: 1 }), db.ConditionFailedError);
  const got = await db.get({ PK: 'P', SK: 'PROFILE' });
  got.n = 99;
  assert.equal((await db.get({ PK: 'P', SK: 'PROFILE' })).n, 3, 'returned items are copies');
  await assert.rejects(db.del({ PK: 'zz', SK: 'zz' }, { ifExists: true }), db.ConditionFailedError);
});
