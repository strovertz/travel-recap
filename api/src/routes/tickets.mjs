// Tickets: one per (leg, member). Editors manage any; viewers only their own.
import * as db from '../lib/db.mjs';
import { ticketKeys, tripPK, strip } from '../lib/keys.mjs';
import { validate, t, SUB_RE } from '../lib/validate.mjs';
import { badRequest, forbidden, notFound } from '../lib/errors.mjs';
import { isId } from '../lib/ids.mjs';
import { requireTripRole, hasRole, getMember } from '../lib/access.mjs';
import { findTripItem } from '../lib/tripdata.mjs';

const ticketSchema = {
  seat: t.str({ default: '' }), cabin: t.str({ default: '' }), baggage: t.str({ default: '' }),
  price: t.money({ nullable: true }), currency: t.currency({ nullable: true }), docId: t.id({ nullable: true }),
};

async function authorize({ identity, params }) {
  const ctx = await requireTripRole(params.id, identity, 'viewer');
  if (params.sub !== identity.sub && !hasRole(ctx.role, 'editor')) throw forbidden('Viewers can only manage their own ticket');
  if (!isId(params.legId) || !SUB_RE.test(params.sub)) throw notFound('Ticket not found');
  return ctx;
}

const ticketSK = (legId, sub) => `TICKET#${legId}#${sub}`;

async function putTicket({ identity, params, body }) {
  const { trip } = await authorize({ identity, params });
  const leg = await findTripItem(params.id, 'LEG', params.legId);
  if (!leg) throw notFound('Leg not found');
  const prev = await db.get({ PK: tripPK(params.id), SK: ticketSK(params.legId, params.sub) });
  if (!prev && !(await getMember(params.id, params.sub))) throw badRequest('sub must be a trip member');
  const base = prev ? Object.fromEntries(Object.keys(ticketSchema).map((k) => [k, prev[k]])) : {};
  const v = validate(ticketSchema, { ...base, ...(body && typeof body === 'object' && !Array.isArray(body) ? body : {}) });
  if (v.price !== null && !v.currency) v.currency = trip.currency;
  if (v.docId && !(await findTripItem(params.id, 'DOC', v.docId))) throw badRequest('docId must be a trip document');
  const now = new Date().toISOString();
  const item = {
    ...ticketKeys(params.id, params.legId, params.sub, leg.departAt), type: 'ticket', tripId: params.id,
    legId: params.legId, sub: params.sub, departAt: leg.departAt, ...v,
    createdAt: prev?.createdAt ?? now, updatedAt: now,
  };
  await db.put(item);
  return strip(item);
}

async function deleteTicket({ identity, params }) {
  await authorize({ identity, params });
  try {
    await db.del({ PK: tripPK(params.id), SK: ticketSK(params.legId, params.sub) }, { ifExists: true });
  } catch (e) {
    if (db.isConditionFailed(e)) throw notFound('Ticket not found');
    throw e;
  }
  return null;
}

export function register(r) {
  r.put('/trips/:id/tickets/:legId/:sub', putTicket);
  r.delete('/trips/:id/tickets/:legId/:sub', deleteTicket);
}
