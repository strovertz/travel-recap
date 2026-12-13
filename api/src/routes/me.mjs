// Profile routes: GET/PUT /me, GET /me/upcoming.
import * as db from '../lib/db.mjs';
import { profileKey, tripKey, userPK, addDays, strip } from '../lib/keys.mjs';
import { validate, t } from '../lib/validate.mjs';

export const DEFAULT_REMINDERS = { email: true, legDays: [1, 7], docDays: 30 };

export function publicProfile(p) {
  const { sub, email, name, lang, currency, homeIata, reminders, storageBytes } = p;
  return { sub, email, name, lang, currency, homeIata, reminders, storageBytes: storageBytes || 0 };
}

/** Returns the stored profile item, creating it from the token identity on first access. */
export async function ensureProfile(identity) {
  const key = profileKey(identity.sub);
  let p = await db.get(key);
  if (!p) {
    const now = new Date().toISOString();
    p = {
      ...key, type: 'profile', sub: identity.sub, email: identity.email, name: identity.name,
      lang: 'pt', currency: 'BRL', homeIata: '', reminders: { ...DEFAULT_REMINDERS },
      storageBytes: 0, createdAt: now, updatedAt: now,
    };
    if (!(await db.putIfNotExists(p))) p = await db.get(key);
  } else if (identity.email && p.email !== identity.email) {
    p = await db.update(key, { email: identity.email });
  }
  return p;
}

const profileSchema = {
  name: t.str({ required: true }),
  lang: t.enum(['en', 'pt'], { required: true }),
  currency: t.currency({ required: true }),
  homeIata: t.iata(),
  reminders: t.obj({
    email: t.bool(),
    legDays: t.arr(t.enum([1, 7]), { max: 2, default: [1, 7] }),
    docDays: t.int({ min: 0, max: 365, default: 30 }),
  }),
};

async function getMe({ identity }) {
  return publicProfile(await ensureProfile(identity));
}

async function putMe({ identity, body }) {
  const current = await ensureProfile(identity);
  const input = validate(profileSchema, body ?? {}, { partial: true });
  if (input.reminders) input.reminders.legDays = [...new Set(input.reminders.legDays)].sort((a, b) => a - b);
  if (input.reminders === null) delete input.reminders;
  const updated = await db.update(profileKey(identity.sub), { ...input, updatedAt: new Date().toISOString() });
  return publicProfile({ ...current, ...updated });
}

/** Memberships of a user: [{ tripId, role, item }] sorted by trip start date desc. */
export async function listMemberships(sub) {
  const rows = await db.query({ index: 'GSI1', pk: userPK(sub), skBeginsWith: 'TRIP#', forward: false });
  return rows.map((m) => ({ tripId: m.PK.slice(5), role: m.role, item: m }));
}

export const tripWithRole = (trip, role) => ({ ...strip(trip), role });

async function upcoming({ identity, query }) {
  const today = query?.today && /^\d{4}-\d{2}-\d{2}$/.test(query.today) ? query.today : new Date().toISOString().slice(0, 10);
  const until = addDays(today, 30);
  const out = { tickets: [], stays: [] };

  const tickets = await db.query({ index: 'GSI1', pk: userPK(identity.sub), skBetween: [`TICKET#${today}`, `TICKET#${until}~`] });
  const memberships = await listMemberships(identity.sub);
  const roles = new Map(memberships.map((m) => [m.tripId, m.role]));
  const tripIds = [...new Set([...tickets.map((x) => x.tripId), ...memberships.map((m) => m.tripId)])];
  const trips = new Map((await db.batchGet(tripIds.map(tripKey))).map((x) => [x.id, x]));

  for (const tk of tickets) {
    if (!roles.has(tk.tripId) || !trips.has(tk.tripId)) continue;
    const leg = await db.get({ PK: tk.PK, SK: `LEG#${tk.departAt}#${tk.legId}` });
    if (!leg) continue;
    out.tickets.push({ trip: tripWithRole(trips.get(tk.tripId), roles.get(tk.tripId)), leg: strip(leg), ticket: strip(tk) });
  }

  for (const m of memberships) {
    const trip = trips.get(m.tripId);
    if (!trip || trip.endDate < addDays(today, -60) || trip.startDate > until) continue;
    const stays = await db.query({ pk: `TRIP#${m.tripId}`, skBetween: [`STAY#${today}`, `STAY#${until}~`] });
    for (const s of stays) out.stays.push({ trip: tripWithRole(trip, m.role), stay: strip(s) });
  }
  out.stays.sort((a, b) => (a.stay.checkIn < b.stay.checkIn ? -1 : 1));
  return out;
}

export function register(r) {
  r.get('/me', getMe);
  r.put('/me', putMe);
  r.get('/me/upcoming', upcoming);
}
