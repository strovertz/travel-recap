// Account routes: GET /me/export, DELETE /me.
import * as db from '../lib/db.mjs';
import { userPK } from '../lib/keys.mjs';
import { deletePrefix } from '../lib/storage.mjs';
import { tripBundle, deleteTripData, removeMemberData, tripItems } from '../lib/tripdata.mjs';
import { ensureProfile, publicProfile, listMemberships } from './me.mjs';
import { listUserDocs } from './documents.mjs';

async function exportData({ identity }) {
  const profile = await ensureProfile(identity);
  const trips = [];
  for (const m of await listMemberships(identity.sub)) {
    const b = await tripBundle(m.tripId, identity.sub, m.role);
    if (b.trip) trips.push(b);
  }
  return {
    exportedAt: new Date().toISOString(),
    profile: publicProfile(profile),
    trips,
    documents: await listUserDocs(identity.sub),
  };
}

async function deleteCognitoUser(username) {
  if (process.env.AUTH_MODE === 'dev') return;
  const mod = await import('@aws-sdk/client-cognito-identity-provider');
  const client = new mod.CognitoIdentityProviderClient({});
  try {
    await client.send(new mod.AdminDeleteUserCommand({ UserPoolId: process.env.USER_POOL_ID, Username: username }));
  } catch (e) {
    if (e?.name !== 'UserNotFoundException') throw e;
  }
}

/**
 * Leaves every trip (deleting trips where the user is the only member). When the user is
 * the last owner of a trip with other members, the longest-standing member is promoted to owner.
 * Then deletes personal documents (and files), every USER#<sub> item and the Cognito user.
 */
async function deleteAccount({ identity }) {
  const sub = identity.sub;
  for (const m of await listMemberships(sub)) {
    const members = (await tripItems(m.tripId)).filter((x) => x.type === 'member');
    const others = members.filter((x) => x.sub !== sub);
    if (!others.length) { await deleteTripData(m.tripId); continue; }
    if (m.role === 'owner' && !others.some((x) => x.role === 'owner')) {
      const rank = { editor: 0, viewer: 1 };
      const heir = [...others].sort((a, b) => rank[a.role] - rank[b.role] || (a.joinedAt < b.joinedAt ? -1 : 1))[0];
      await db.put({ ...heir, role: 'owner' });
    }
    await removeMemberData(m.tripId, sub);
  }
  // Leftover GSI1 rows (e.g. tickets of trips already gone) and everything under USER#<sub>.
  const leftovers = await db.query({ index: 'GSI1', pk: userPK(sub) });
  const own = await db.query({ pk: userPK(sub) });
  await db.batchWrite({ deletes: [...leftovers, ...own] });
  await deletePrefix(`users/${sub}/`);
  await deleteCognitoUser(identity.username || sub);
  return null;
}

export function register(r) {
  r.get('/me/export', exportData);
  r.delete('/me', deleteAccount);
}

