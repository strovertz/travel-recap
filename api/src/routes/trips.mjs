// Trip routes: list, create, bundle, update, delete.
import * as db from '../lib/db.mjs';
import { tripKey, memberKeys } from '../lib/keys.mjs';
import { validate, t } from '../lib/validate.mjs';
import { badRequest } from '../lib/errors.mjs';
import { newId } from '../lib/ids.mjs';
import { requireTripRole } from '../lib/access.mjs';
import { tripBundle, deleteTripData, tripItems } from '../lib/tripdata.mjs';
import { ensureProfile, listMemberships, tripWithRole } from './me.mjs';

export const tripSchema = {
  name: t.str({ required: true }),
  origin: t.str({ default: '' }),
  startDate: t.date({ required: true }),
  endDate: t.date({ required: true }),
  currency: t.currency({ default: 'BRL' }),
  cover: t.str({ max: 500, default: '' }),
  status: t.enum(['planning', 'booked', 'done'], { default: 'planning' }),
};
const TRIP_FIELDS = Object.keys(tripSchema);

function checkDates(v) {
  if (v.endDate < v.startDate) throw badRequest('endDate must be on or after startDate');
}

async function listTrips({ identity }) {
  const memberships = await listMemberships(identity.sub);
  const trips = await db.batchGet(memberships.map((m) => tripKey(m.tripId)));
  const byId = new Map(trips.map((x) => [x.id, x]));
  return memberships.filter((m) => byId.has(m.tripId)).map((m) => tripWithRole(byId.get(m.tripId), m.role))
    .sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0));
}

async function createTrip({ identity, body }) {
  const profile = await ensureProfile(identity);
  const v = validate(tripSchema, { currency: profile.currency, ...body });
  checkDates(v);
  const id = newId();
  const now = new Date().toISOString();
  const trip = { ...tripKey(id), type: 'trip', id, ...v, createdAt: now, updatedAt: now, createdBy: identity.sub };
  const member = {
    ...memberKeys(id, identity.sub, v.startDate), type: 'member', tripId: id,
    sub: identity.sub, name: profile.name, email: profile.email, role: 'owner', joinedAt: now,
  };
  await db.transactWrite([{ put: trip, ifNotExists: true }, { put: member, ifNotExists: true }]);
  return { status: 201, body: tripWithRole(trip, 'owner') };
}

async function getTrip({ identity, params }) {
  const { role } = await requireTripRole(params.id, identity, 'viewer');
  return tripBundle(params.id, identity.sub, role);
}

async function updateTrip({ identity, params, body }) {
  const { trip, role } = await requireTripRole(params.id, identity, 'owner');
  const current = Object.fromEntries(TRIP_FIELDS.map((k) => [k, trip[k]]));
  const v = validate(tripSchema, { ...current, ...(body && typeof body === 'object' ? body : {}) });
  checkDates(v);
  const updated = { ...trip, ...v, updatedAt: new Date().toISOString() };
  const ops = [{ put: updated }];
  if (v.startDate !== trip.startDate) {
    // Member GSI1SK carries the start date: rewrite every membership.
    const members = (await tripItems(params.id)).filter((x) => x.type === 'member');
    for (const m of members) ops.push({ put: { ...m, ...memberKeys(params.id, m.sub, v.startDate) } });
  }
  await db.transactWrite(ops);
  return tripWithRole(updated, role);
}

async function deleteTrip({ identity, params }) {
  await requireTripRole(params.id, identity, 'owner');
  await deleteTripData(params.id);
  return null;
}

export function register(r) {
  r.get('/trips', listTrips);
  r.post('/trips', createTrip);
  r.get('/trips/:id', getTrip);
  r.put('/trips/:id', updateTrip);
  r.delete('/trips/:id', deleteTrip);
}
