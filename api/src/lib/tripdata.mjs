// Trip-wide data helpers shared by routes: bundle, cascading deletes, storage accounting.
import * as db from './db.mjs';
import { tripPK, profileKey, strip } from './keys.mjs';
import { deleteObject, deletePrefix, tripDocKey, userDocKey } from './storage.mjs';
import { tooLarge } from './errors.mjs';

export const maxDocBytes = () => Number(process.env.MAX_DOC_BYTES) || 10485760;
export const maxUserBytes = () => Number(process.env.MAX_USER_BYTES) || 209715200;

/** Reserves `bytes` of quota for `sub` (413 when it would exceed MAX_USER_BYTES). */
export async function reserveStorage(sub, bytes) {
  if (!bytes) return;
  try {
    await db.increment(profileKey(sub), 'storageBytes', bytes, { max: maxUserBytes() });
  } catch (e) {
    if (db.isConditionFailed(e)) throw tooLarge('Storage quota exceeded');
    throw e;
  }
}

/** Releases quota; ignores missing profiles. */
export async function releaseStorage(sub, bytes) {
  if (!bytes || !sub) return;
  try { await db.increment(profileKey(sub), 'storageBytes', -bytes); } catch (e) {
    if (!db.isConditionFailed(e)) throw e;
  }
}

export const docObjectKey = (doc) => (doc.scope === 'trip' ? tripDocKey(doc.tripId, doc.id) : userDocKey(doc.ownerSub, doc.id));

/** Deletes a document item, its object and its quota. */
export async function deleteDocument(doc) {
  await db.del({ PK: doc.PK, SK: doc.SK });
  await deleteObject(docObjectKey(doc));
  await releaseStorage(doc.ownerSub, doc.size);
}

const byKey = (f) => (a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0);

/** Finds an item of a trip by SK prefix ('LEG', 'STAY', ...) and id. */
export async function findTripItem(tripId, prefix, id) {
  const rows = await db.query({ pk: tripPK(tripId), skBeginsWith: `${prefix}#` });
  return rows.find((r) => r.id === id) ?? null;
}

export const tripItems = (tripId) => db.query({ pk: tripPK(tripId) });

/** Full bundle for GET /trips/{id}. Private documents of others are hidden. */
export async function tripBundle(tripId, viewerSub, role) {
  const rows = await tripItems(tripId);
  const b = { trip: null, members: [], legs: [], tickets: [], stays: [], activities: [], expenses: [], checklists: [], documents: [] };
  const lists = { member: 'members', leg: 'legs', ticket: 'tickets', stay: 'stays', activity: 'activities', expense: 'expenses', checklist: 'checklists', document: 'documents' };
  for (const it of rows) {
    if (it.type === 'trip') { b.trip = { ...strip(it), role }; continue; }
    if (it.type === 'document' && it.visibility === 'private' && it.ownerSub !== viewerSub) continue;
    const list = lists[it.type];
    if (list) b[list].push(strip(it));
  }
  // legs/stays/activities/expenses already ordered by date through the SK.
  b.members.sort(byKey('joinedAt'));
  b.tickets.sort((x, y) => (x.departAt + x.sub < y.departAt + y.sub ? -1 : 1));
  b.checklists.sort(byKey('createdAt'));
  b.documents.sort(byKey('createdAt'));
  return b;
}

/** Deletes every item of a trip, its files and returns quota to the uploaders. */
export async function deleteTripData(tripId) {
  const rows = await tripItems(tripId);
  const quota = new Map();
  for (const it of rows) if (it.type === 'document' && it.size) quota.set(it.ownerSub, (quota.get(it.ownerSub) || 0) + it.size);
  await db.batchWrite({ deletes: rows });
  await deletePrefix(`trips/${tripId}/`);
  for (const [sub, bytes] of quota) await releaseStorage(sub, bytes);
}

/**
 * Removes a member and their personal data in a trip: membership, tickets,
 * personal checklists and private documents. Trip-visible documents stay with the trip.
 */
export async function removeMemberData(tripId, sub) {
  const rows = await tripItems(tripId);
  const deletes = [];
  const docs = [];
  for (const it of rows) {
    if (it.type === 'member' && it.sub === sub) deletes.push(it);
    else if (it.type === 'ticket' && it.sub === sub) deletes.push(it);
    else if (it.type === 'checklist' && it.owner === sub) deletes.push(it);
    else if (it.type === 'document' && it.ownerSub === sub && it.visibility === 'private') docs.push(it);
  }
  await db.batchWrite({ deletes });
  for (const d of docs) await deleteDocument(d);
}
