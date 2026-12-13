// Generic CRUD for trip items: legs, stays, activities, expenses, checklists.
import * as db from '../lib/db.mjs';
import { legKeys, stayKeys, activityKeys, expenseKeys, checklistKeys, ticketKeys, tripPK, strip } from '../lib/keys.mjs';
import { validate, t, LIMITS } from '../lib/validate.mjs';
import { badRequest, conflict, notFound, forbidden } from '../lib/errors.mjs';
import { newId, isId } from '../lib/ids.mjs';
import { requireTripRole, hasRole } from '../lib/access.mjs';
import { findTripItem } from '../lib/tripdata.mjs';

const place = () => t.str({ required: true });
const normPlace = (s) => (/^[A-Za-z]{3}$/.test(s) ? s.toUpperCase() : s);

const schemas = {
  legs: {
    mode: t.enum(['flight', 'train', 'bus', 'car', 'boat'], { default: 'flight' }),
    from: place(), to: place(),
    departAt: t.datetime({ required: true }), arriveAt: t.datetime({ nullable: true }),
    fromTz: t.tz({ nullable: true }), toTz: t.tz({ nullable: true }),
    carrier: t.str({ default: '' }), number: t.str({ default: '' }), pnr: t.str({ default: '' }),
    notes: t.text({ default: '' }),
  },
  stays: {
    kind: t.enum(['hotel', 'rental', 'friends', 'other'], { default: 'hotel' }),
    name: t.str({ required: true }), address: t.str({ default: '' }),
    lat: t.num({ min: -90, max: 90, nullable: true }), lon: t.num({ min: -180, max: 180, nullable: true }),
    checkIn: t.date({ required: true }), checkOut: t.date({ required: true }),
    rooms: t.arr(t.obj({ name: t.str({ default: '' }), members: t.arr(t.sub({ required: true }), { max: LIMITS.membersPerTrip, default: [] }) }), { max: 20, default: [] }),
    price: t.money({ nullable: true }), currency: t.currency({ nullable: true }),
    confirmation: t.str({ default: '' }), notes: t.text({ default: '' }),
  },
  activities: {
    date: t.date({ required: true }),
    time: t.str({ max: 5, pattern: /^([01]\d|2[0-3]):[0-5]\d$/, patternMsg: 'must be HH:mm', nullable: true }),
    title: t.str({ required: true }), place: t.str({ default: '' }),
    link: t.str({ max: 500, pattern: /^https?:\/\/\S+$/i, patternMsg: 'must be an http(s) URL', default: '' }),
    notes: t.text({ default: '' }),
  },
  expenses: {
    date: t.date({ required: true }), title: t.str({ required: true }), category: t.str({ default: 'other' }),
    amount: t.money({ required: true }), currency: t.currency({ nullable: true }),
    paidBy: t.sub({ required: true }),
    split: t.arr(t.obj({ sub: t.sub({ required: true }), amount: t.money({ required: true }) }), { max: LIMITS.membersPerTrip, required: true }),
  },
  checklists: {
    title: t.str({ required: true }), owner: t.sub({ nullable: true }),
    items: t.arr(t.obj({
      id: t.id({ nullable: true }), text: t.str({ required: true }), done: t.bool(), doneBy: t.sub({ nullable: true }),
    }), { max: LIMITS.checklistItems, default: [] }),
  },
};

export const COLLECTIONS = {
  legs: { type: 'leg', prefix: 'LEG', max: LIMITS.legsPerTrip, keys: (tid, id, v) => legKeys(tid, id, v.departAt) },
  stays: { type: 'stay', prefix: 'STAY', max: LIMITS.itemsPerTrip, keys: (tid, id, v) => stayKeys(tid, id, v.checkIn) },
  activities: { type: 'activity', prefix: 'ACT', max: LIMITS.itemsPerTrip, keys: (tid, id, v) => activityKeys(tid, id, v.date) },
  expenses: { type: 'expense', prefix: 'EXP', max: LIMITS.itemsPerTrip, keys: (tid, id, v) => expenseKeys(tid, id, v.date) },
  checklists: { type: 'checklist', prefix: 'CHK', max: LIMITS.itemsPerTrip, keys: (tid, id) => checklistKeys(tid, id) },
};

async function memberSubs(tripId) {
  return new Set((await db.query({ pk: tripPK(tripId), skBeginsWith: 'MEMBER#' })).map((m) => m.sub));
}

/** Per-type normalization and cross-field checks. `prev` is the stored entity on update. */
async function finish(kind, v, { trip, tripId, identity, prev }) {
  // Subs already referenced by the stored item stay valid even if they left the trip.
  const prevSubs = new Set(prev ? [prev.paidBy, ...(prev.split || []).map((x) => x.sub), ...(prev.rooms || []).flatMap((r) => r.members || [])].filter(Boolean) : []);
  const known = (sub) => prevSubs.has(sub);
  switch (kind) {
    case 'legs':
      v.from = normPlace(v.from); v.to = normPlace(v.to);
      break;
    case 'stays': {
      if (v.checkOut < v.checkIn) throw badRequest('checkOut must be on or after checkIn');
      if ((v.lat === null) !== (v.lon === null)) throw badRequest('lat and lon must be given together');
      if (v.price !== null && !v.currency) v.currency = trip.currency;
      const subs = await memberSubs(tripId);
      for (const room of v.rooms) for (const s of room.members) if (!subs.has(s) && !known(s)) throw badRequest('rooms members must be trip members');
      break;
    }
    case 'expenses': {
      if (!v.currency) v.currency = trip.currency;
      if (!v.split.length) throw badRequest('split must have at least one entry');
      const seen = new Set();
      for (const s of v.split) { if (seen.has(s.sub)) throw badRequest('split has duplicate members'); seen.add(s.sub); }
      const sum = v.split.reduce((a, s) => a + Math.round(s.amount * 100), 0);
      if (Math.abs(sum - Math.round(v.amount * 100)) > 1) throw badRequest('split must add up to amount');
      const subs = await memberSubs(tripId);
      for (const s of [v.paidBy, ...seen]) if (!subs.has(s) && !known(s)) throw badRequest('paidBy and split must reference trip members');
      break;
    }
    case 'checklists': {
      for (const it of v.items) {
        if (!it.id) it.id = newId();
        if (it.done && !it.doneBy) it.doneBy = (prev?.items || []).find((p) => p.id === it.id && p.done)?.doneBy || identity.sub;
        if (!it.done) it.doneBy = null;
      }
      if (new Set(v.items.map((i) => i.id)).size !== v.items.length) throw badRequest('items must have unique ids');
      if (v.owner && v.owner !== prev?.owner) {
        const subs = await memberSubs(tripId);
        if (!subs.has(v.owner)) throw badRequest('owner must be a trip member');
      }
      break;
    }
    default:
  }
  return v;
}

function collection(name) {
  const c = COLLECTIONS[name];
  if (!c) throw notFound('Not found');
  return c;
}

/** Checklists: personal ones can be managed by their owner even as viewer. */
function checklistAllowed(role, identity, prevOwner, nextOwner) {
  if (hasRole(role, 'editor')) return true;
  return (prevOwner === undefined || prevOwner === identity.sub) && nextOwner === identity.sub;
}

async function createItem({ identity, params, body }) {
  const c = collection(params.kind);
  const isChk = params.kind === 'checklists';
  const { trip, role } = await requireTripRole(params.id, identity, isChk ? 'viewer' : 'editor');
  const v = validate(schemas[params.kind], body ?? {});
  if (isChk && !checklistAllowed(role, identity, undefined, v.owner)) throw forbidden('Requires editor role');
  await finish(params.kind, v, { trip, tripId: params.id, identity });
  const count = (await db.query({ pk: tripPK(params.id), skBeginsWith: `${c.prefix}#` })).length;
  if (count >= c.max) throw conflict(`Limit of ${c.max} ${params.kind} per trip reached`);
  const id = newId();
  const now = new Date().toISOString();
  const item = { ...c.keys(params.id, id, v), type: c.type, tripId: params.id, id, ...v, createdAt: now, updatedAt: now };
  await db.put(item, { ifNotExists: true });
  return { status: 201, body: strip(item) };
}

async function loadExisting(c, tripId, itemId) {
  if (!isId(itemId)) throw notFound('Item not found');
  const prev = await findTripItem(tripId, c.prefix, itemId);
  if (!prev) throw notFound('Item not found');
  return prev;
}

async function updateItem({ identity, params, body }) {
  const c = collection(params.kind);
  const isChk = params.kind === 'checklists';
  const { trip, role } = await requireTripRole(params.id, identity, isChk ? 'viewer' : 'editor');
  const prev = await loadExisting(c, params.id, params.itemId);
  const fields = Object.keys(schemas[params.kind]);
  const merged = { ...Object.fromEntries(fields.map((f) => [f, prev[f]])), ...(body && typeof body === 'object' && !Array.isArray(body) ? body : {}) };
  const v = validate(schemas[params.kind], merged);
  if (isChk && !checklistAllowed(role, identity, prev.owner, v.owner)) throw forbidden('Requires editor role');
  await finish(params.kind, v, { trip, tripId: params.id, identity, prev });
  const item = { ...c.keys(params.id, prev.id, v), type: c.type, tripId: params.id, id: prev.id, ...v, createdAt: prev.createdAt, updatedAt: new Date().toISOString() };
  const ops = [];
  if (item.SK !== prev.SK) ops.push({ delete: prev });
  ops.push({ put: item });
  if (params.kind === 'legs' && v.departAt !== prev.departAt) {
    const tickets = await db.query({ pk: tripPK(params.id), skBeginsWith: `TICKET#${prev.id}#` });
    for (const tk of tickets) ops.push({ put: { ...tk, ...ticketKeys(params.id, prev.id, tk.sub, v.departAt), departAt: v.departAt } });
  }
  await db.transactWrite(ops);
  return strip(item);
}

async function deleteItem({ identity, params }) {
  const c = collection(params.kind);
  const isChk = params.kind === 'checklists';
  const { role } = await requireTripRole(params.id, identity, isChk ? 'viewer' : 'editor');
  const prev = await loadExisting(c, params.id, params.itemId);
  if (isChk && !hasRole(role, 'editor') && prev.owner !== identity.sub) throw forbidden('Requires editor role');
  const deletes = [prev];
  if (params.kind === 'legs') deletes.push(...await db.query({ pk: tripPK(params.id), skBeginsWith: `TICKET#${prev.id}#` }));
  if (deletes.length <= 100) await db.transactWrite(deletes.map((d) => ({ delete: d })));
  else await db.batchWrite({ deletes });
  return null;
}

export function register(r) {
  const kinds = Object.keys(COLLECTIONS);
  for (const k of kinds) {
    r.post(`/trips/:id/${k}`, (ctx) => createItem({ ...ctx, params: { ...ctx.params, kind: k } }));
    r.put(`/trips/:id/${k}/:itemId`, (ctx) => updateItem({ ...ctx, params: { ...ctx.params, kind: k } }));
    r.delete(`/trips/:id/${k}/:itemId`, (ctx) => deleteItem({ ...ctx, params: { ...ctx.params, kind: k } }));
  }
}
