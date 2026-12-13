process.env.DB_MODE = 'memory';

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../src/lib/db.mjs';
import { outbox } from '../src/lib/mail.mjs';
import * as K from '../src/lib/keys.mjs';
import { runReminders, todayInSaoPaulo, handler } from '../src/jobs/reminders.mjs';
import { renderReminderEmail } from '../src/jobs/templates.mjs';

const TODAY = '2026-12-13';
const APP = 'https://travel.example.test';

async function profile(sub, { lang = 'pt', email = true, legDays = [1, 7], name = sub } = {}) {
  await db.put({ ...K.profileKey(sub), type: 'profile', sub, email: `${sub}@ex.test`, name, lang, currency: 'BRL', homeIata: '', reminders: { email, legDays, docDays: 30 }, storageBytes: 0 });
}
async function trip(id, { status = 'booked', name = `Trip ${id}`, members = [] } = {}) {
  await db.put({ ...K.tripKey(id), type: 'trip', id, name, origin: 'GRU', startDate: '2026-12-14', endDate: '2026-12-30', currency: 'BRL', status });
  for (const sub of members) {
    await db.put({ ...K.memberKeys(id, sub, '2026-12-14'), type: 'member', sub, name: sub, email: `${sub}@ex.test`, role: 'editor' });
  }
}
async function leg(tripId, legId, departAt, extra = {}) {
  await db.put({ ...K.legKeys(tripId, legId, departAt), type: 'leg', id: legId, mode: 'flight', from: 'GRU', to: 'LIS', departAt, arriveAt: departAt, carrier: 'TP', number: '88', ...extra });
}
async function stay(tripId, stayId, checkIn, extra = {}) {
  await db.put({ ...K.stayKeys(tripId, stayId, checkIn), type: 'stay', id: stayId, kind: 'hotel', name: 'Hotel Sol', checkIn, checkOut: K.addDays(checkIn, 3), ...extra });
}
async function tripDoc(tripId, docId, ownerSub, expiresAt, visibility = 'trip', title = 'Seguro') {
  await db.put({ ...K.tripDocKeys(tripId, docId, expiresAt), type: 'document', id: docId, scope: 'trip', tripId, ownerSub, kind: 'insurance', title, expiresAt, visibility, uploaded: true });
}
async function userDoc(sub, docId, expiresAt, title = 'Passaporte') {
  await db.put({ ...K.userDocKeys(sub, docId, expiresAt), type: 'document', id: docId, scope: 'user', tripId: null, ownerSub: sub, kind: 'passport', title, expiresAt, visibility: 'private', uploaded: true });
}
const mailsTo = (sub) => outbox.filter((m) => m.to === `${sub}@ex.test`);
const run = () => runReminders({ today: TODAY, appUrl: APP });

beforeEach(() => { db.resetMemory(); outbox.length = 0; });

test('todayInSaoPaulo uses America/Sao_Paulo', () => {
  assert.equal(todayInSaoPaulo(new Date('2026-12-14T02:30:00Z')), '2026-12-13');
  assert.equal(todayInSaoPaulo(new Date('2026-12-14T03:30:00Z')), '2026-12-14');
});

test('one e-mail per user grouping legs, stays and docs, in the user language', async () => {
  await profile('ana', { lang: 'pt' });
  await profile('bob', { lang: 'en' });
  await trip('t1', { members: ['ana', 'bob'] });
  await trip('t2', { members: ['ana'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  await stay('t1', 's1', '2026-12-20');
  await leg('t2', 'l2', '2026-12-20T08:00', { mode: 'train', from: 'Porto', to: 'Lisboa', carrier: 'CP', number: '120' });
  await userDoc('ana', 'd1', K.addDays(TODAY, 30));
  await leg('t1', 'lx', '2026-12-16T10:00'); // +3 days: not reminded

  const r = await run();
  assert.deepEqual(r, { users: 2, emails: 2, skipped: 0 });
  assert.equal(outbox.length, 2);
  const [a] = mailsTo('ana');
  const [b] = mailsTo('bob');
  assert.match(a.subject, /Lembretes de viagem/);
  assert.match(a.text, /Voo: GRU → LIS/);
  assert.match(a.text, /2026-12-14 10:30 · TP 88 · \(amanhã\)/);
  assert.match(a.text, /Trem: Porto → Lisboa/);
  assert.match(a.text, /Estadia: Hotel Sol/);
  assert.match(a.text, /Documento: Passaporte/);
  assert.ok(a.text.includes(`${APP}/#/trips/t1`) && a.text.includes(`${APP}/#/trips/t2`));
  assert.ok(!a.text.includes('2026-12-16'));
  assert.match(a.html, /#00a862/);
  assert.match(b.subject, /Travel reminders/);
  assert.match(b.text, /Flight: GRU → LIS/);
  assert.match(b.text, /tomorrow/);
  assert.match(b.text, /in 7 days/);
  assert.ok(!b.text.includes('Passaporte'));
  assert.ok(!b.text.includes('Porto'));
});

test('respects reminders.email opt-out', async () => {
  await profile('ana', { email: false });
  await profile('bob');
  await trip('t1', { members: ['ana', 'bob'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  const r = await run();
  assert.equal(mailsTo('ana').length, 0);
  assert.equal(mailsTo('bob').length, 1);
  assert.deepEqual(r, { users: 2, emails: 1, skipped: 1 });
});

test('legDays [7] only skips the 1-day reminders', async () => {
  await profile('ana', { legDays: [7] });
  await trip('t1', { members: ['ana'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  await stay('t1', 's1', '2026-12-14', { name: 'Tomorrow Inn' });
  let r = await run();
  assert.equal(outbox.length, 0);
  assert.equal(r.skipped, 1);

  db.resetMemory();
  await profile('ana', { legDays: [7] });
  await trip('t1', { members: ['ana'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  await leg('t1', 'l7', '2026-12-20T09:00', { to: 'MAD' });
  r = await run();
  assert.equal(outbox.length, 1);
  assert.match(outbox[0].text, /GRU → MAD/);
  assert.ok(!outbox[0].text.includes('GRU → LIS'));
});

test('idempotent: second run the same day sends nothing; marker has ttl ~3 days', async () => {
  await profile('ana');
  await trip('t1', { members: ['ana'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  const now = Date.now();
  await runReminders({ today: TODAY, appUrl: APP, now });
  const r2 = await run();
  assert.equal(outbox.length, 1);
  assert.deepEqual(r2, { users: 1, emails: 0, skipped: 1 });
  const marker = await db.get(K.reminderKey('ana', TODAY));
  assert.ok(marker);
  assert.equal(marker.ttl, Math.floor(now / 1000) + 3 * 86400);
  // a new day sends again
  await runReminders({ today: '2026-12-07', appUrl: APP }); // leg is +7 from 12-07
  assert.equal(outbox.length, 2);
});

test('document reminders only go to the holder (private and trip-visible)', async () => {
  await profile('ana');
  await profile('bob');
  await profile('cai');
  await trip('t1', { members: ['ana', 'bob', 'cai'] });
  await tripDoc('t1', 'dp', 'ana', K.addDays(TODAY, 30), 'private', 'Visto Ana');
  await tripDoc('t1', 'dt', 'bob', K.addDays(TODAY, 30), 'trip', 'Seguro Bob');
  await userDoc('cai', 'du', K.addDays(TODAY, 30), 'Passaporte Cai');
  await tripDoc('t1', 'dl', 'ana', K.addDays(TODAY, 31), 'trip', 'Later'); // not today
  await run();
  assert.equal(outbox.length, 3);
  const [a] = mailsTo('ana'); const [b] = mailsTo('bob'); const [c] = mailsTo('cai');
  assert.ok(a.text.includes('Visto Ana') && !a.text.includes('Seguro Bob') && !a.text.includes('Later'));
  assert.ok(b.text.includes('Seguro Bob') && !b.text.includes('Visto Ana'));
  assert.ok(c.text.includes('Passaporte Cai') && !c.text.includes('Visto') && !c.text.includes('Seguro'));
  assert.ok(c.text.includes(`${APP}/#/documents`));
});

test('done trips are skipped', async () => {
  await profile('ana');
  await trip('t1', { status: 'done', members: ['ana'] });
  await leg('t1', 'l1', '2026-12-14T10:30');
  await tripDoc('t1', 'd1', 'ana', K.addDays(TODAY, 30));
  const r = await run();
  assert.equal(outbox.length, 0);
  assert.deepEqual(r, { users: 0, emails: 0, skipped: 0 });
});

test('HTML escapes user strings', async () => {
  await profile('ana', { name: '<b>Ana</b>' });
  await trip('t1', { name: 'Trip <script>alert(1)</script>', members: ['ana'] });
  await stay('t1', 's1', '2026-12-14', { name: '"Hotel" & <img src=x onerror=1>' });
  await run();
  const { html, text } = outbox[0];
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>Ana'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&quot;Hotel&quot; &amp; &lt;img'));
  assert.ok(text.includes('"Hotel" & <img src=x onerror=1>'));
});

test('template strips newlines from subject-adjacent text and handles single item', () => {
  const m = renderReminderEmail({ lang: 'en', name: 'X\nY', appUrl: APP + '/', groups: [{ tripId: 'a b', tripName: 'T', items: [{ kind: 'doc', data: { title: 'P', expiresAt: '2027-01-01' } }] }] });
  assert.equal(m.subject, 'Travel reminder');
  assert.ok(m.text.startsWith('Hi, X Y!'));
  assert.ok(m.text.includes(`${APP}/#/trips/a%20b`));
});

test('handler runs with memory db and returns summary', async () => {
  const r = await handler({ today: TODAY });
  assert.deepEqual(r, { users: 0, emails: 0, skipped: 0 });
});
