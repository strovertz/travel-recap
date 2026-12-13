// Role checks for trips. Non-members get 404 (trip existence is not revealed).
import * as db from './db.mjs';
import { tripKey } from './keys.mjs';
import { forbidden, notFound } from './errors.mjs';
import { ID_PATTERN } from './validate.mjs';

export const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };
export const hasRole = (role, min) => (ROLE_RANK[role] || 0) >= ROLE_RANK[min];

export async function getMember(tripId, sub) {
  return db.get({ PK: `TRIP#${tripId}`, SK: `MEMBER#${sub}` });
}

/**
 * Loads trip + caller membership and enforces `min` role.
 * Returns { trip (raw item), member (raw item), role }.
 */
export async function requireTripRole(tripId, identity, min = 'viewer') {
  if (!ID_PATTERN.test(tripId)) throw notFound('Trip not found');
  const [trip, member] = await Promise.all([db.get(tripKey(tripId)), getMember(tripId, identity.sub)]);
  if (!trip || !member) throw notFound('Trip not found');
  if (!hasRole(member.role, min)) throw forbidden(`Requires ${min} role`);
  return { trip, member, role: member.role };
}

