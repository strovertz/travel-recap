// Members and invites.
import * as db from '../lib/db.mjs';
import { tripKey, memberKeys, inviteKey, strip } from '../lib/keys.mjs';
import { validate, t, LIMITS, SUB_RE } from '../lib/validate.mjs';
import { conflict, notFound } from '../lib/errors.mjs';
import { newToken, sha256hex, TOKEN_RE } from '../lib/ids.mjs';
import { requireTripRole, getMember } from '../lib/access.mjs';
import { tripItems, removeMemberData } from '../lib/tripdata.mjs';
import { sendMail, escapeHtml } from '../lib/mail.mjs';
import { ensureProfile } from './me.mjs';

export const INVITE_TTL_DAYS = 7;
const ACCEPTED_TOMBSTONE_SECONDS = 24 * 3600;

const appUrl = () => (process.env.APP_URL || '').replace(/\/+$/, '');
export const inviteUrl = (token) => `${appUrl()}/#/invite/${token}`;

const ROLE_LABEL = {
  pt: { owner: 'dono(a)', editor: 'editor(a)', viewer: 'leitor(a)' },
  en: { owner: 'owner', editor: 'editor', viewer: 'viewer' },
};

export function inviteEmail(lang, { inviterName, tripName, role, url }) {
  const l = lang === 'en' ? 'en' : 'pt';
  const r = ROLE_LABEL[l][role];
  const subject = l === 'en' ? `${inviterName} invited you to "${tripName}"` : `${inviterName} convidou você para "${tripName}"`;
  const lines = l === 'en'
    ? [`${inviterName} invited you to join the trip "${tripName}" as ${r}.`, '', `Accept the invite: ${url}`, '', 'The link expires in 7 days.']
    : [`${inviterName} convidou você para a viagem "${tripName}" como ${r}.`, '', `Aceite o convite: ${url}`, '', 'O link expira em 7 dias.'];
  const cta = l === 'en' ? 'Accept invite' : 'Aceitar convite';
  const html = `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;color:#07130d">`
    + `<p>${escapeHtml(lines[0])}</p>`
    + `<p><a href="${escapeHtml(url)}" style="background:#00a862;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${cta}</a></p>`
    + `<p style="color:#555;font-size:13px">${escapeHtml(lines[4])}</p></body></html>`;
  return { subject, text: lines.join('\n'), html };
}

const inviteSchema = {
  role: t.enum(['owner', 'editor', 'viewer'], { required: true }),
  email: t.email({ nullable: true }),
};

async function createInvite({ identity, params, body }) {
  const { trip } = await requireTripRole(params.id, identity, 'owner');
  const v = validate(inviteSchema, body ?? {});
  const email = v.email ? v.email.toLowerCase() : null;
  const inviter = await ensureProfile(identity);
  const token = newToken();
  const now = Date.now();
  const expiresAt = new Date(now + INVITE_TTL_DAYS * 86400e3).toISOString();
  await db.put({
    ...inviteKey(sha256hex(token)), type: 'invite', tripId: trip.id, role: v.role, email,
    invitedBy: identity.sub, invitedByName: inviter.name, createdAt: new Date(now).toISOString(),
    expiresAt, ttl: Math.floor(now / 1000) + INVITE_TTL_DAYS * 86400,
  }, { ifNotExists: true });
  const url = inviteUrl(token);
  if (email) {
    const msg = inviteEmail(inviter.lang, { inviterName: inviter.name, tripName: trip.name, role: v.role, url });
    await sendMail({ to: email, ...msg });
  }
  return { status: 201, body: { token, url, role: v.role, email, expiresAt } };
}

/** Loads a pending (not accepted, not expired) invite or throws 404. */
async function loadInvite(token, { allowAcceptedBy } = {}) {
  if (!TOKEN_RE.test(token)) throw notFound('Invite not found');
  const inv = await db.get(inviteKey(sha256hex(token)));
  if (!inv) throw notFound('Invite not found');
  if (inv.acceptedBy) {
    if (allowAcceptedBy && inv.acceptedBy === allowAcceptedBy) return inv;
    throw notFound('Invite not found');
  }
  if (Date.parse(inv.expiresAt) <= Date.now()) throw notFound('Invite expired');
  return inv;
}

async function getInvite({ params }) {
  const inv = await loadInvite(params.token);
  const trip = await db.get(tripKey(inv.tripId));
  if (!trip) throw notFound('Invite not found');
  return { tripName: trip.name, role: inv.role, invitedBy: inv.invitedByName };
}

/**
 * Accepts an invite. Idempotent: the invite is replaced by a short-lived tombstone
 * (acceptedBy) so a retry by the same user returns the same tripId; nobody else can reuse it.
 */
async function acceptInvite({ identity, params }) {
  const inv = await loadInvite(params.token, { allowAcceptedBy: identity.sub });
  if (inv.acceptedBy) return { tripId: inv.tripId };
  const trip = await db.get(tripKey(inv.tripId));
  if (!trip) throw notFound('Invite not found');
  const tombstone = {
    ...inviteKey(inv.PK.slice(7)), type: 'invite', tripId: inv.tripId, role: inv.role,
    acceptedBy: identity.sub, acceptedAt: new Date().toISOString(),
    expiresAt: inv.expiresAt, ttl: Math.floor(Date.now() / 1000) + ACCEPTED_TOMBSTONE_SECONDS,
  };
  const existing = await getMember(inv.tripId, identity.sub);
  if (existing) {
    // Already a member: keep the current role, consume the invite.
    await db.put(tombstone);
    return { tripId: inv.tripId };
  }
  const members = (await tripItems(inv.tripId)).filter((x) => x.type === 'member');
  if (members.length >= LIMITS.membersPerTrip) throw conflict(`A trip can have at most ${LIMITS.membersPerTrip} members`);
  const profile = await ensureProfile(identity);
  const member = {
    ...memberKeys(inv.tripId, identity.sub, trip.startDate), type: 'member', tripId: inv.tripId,
    sub: identity.sub, name: profile.name, email: profile.email, role: inv.role, joinedAt: new Date().toISOString(),
  };
  try {
    await db.transactWrite([{ put: member, ifNotExists: true }, { put: tombstone }]);
  } catch (e) {
    if (!db.isConditionFailed(e)) throw e; // concurrent accept by the same user: already a member
  }
  return { tripId: inv.tripId };
}

const ownerCount = (members) => members.filter((m) => m.role === 'owner').length;

async function updateMember({ identity, params, body }) {
  await requireTripRole(params.id, identity, 'owner');
  if (!SUB_RE.test(params.sub)) throw notFound('Member not found');
  const { role } = validate({ role: t.enum(['owner', 'editor', 'viewer'], { required: true }) }, body ?? {});
  const members = (await tripItems(params.id)).filter((x) => x.type === 'member');
  const target = members.find((m) => m.sub === params.sub);
  if (!target) throw notFound('Member not found');
  if (target.role === 'owner' && role !== 'owner' && ownerCount(members) === 1) throw conflict('The last owner cannot be demoted');
  const updated = { ...target, role };
  await db.put(updated);
  return strip(updated);
}

async function removeMember({ identity, params }) {
  const self = params.sub === identity.sub;
  await requireTripRole(params.id, identity, self ? 'viewer' : 'owner');
  if (!SUB_RE.test(params.sub)) throw notFound('Member not found');
  const members = (await tripItems(params.id)).filter((x) => x.type === 'member');
  const target = members.find((m) => m.sub === params.sub);
  if (!target) throw notFound('Member not found');
  if (target.role === 'owner' && ownerCount(members) === 1) throw conflict('The last owner cannot leave the trip');
  await removeMemberData(params.id, params.sub);
  return null;
}

export function register(r) {
  r.post('/trips/:id/invites', createInvite);
  r.get('/invites/:token', getInvite);
  r.post('/invites/:token/accept', acceptInvite);
  r.put('/trips/:id/members/:sub', updateMember);
  r.delete('/trips/:id/members/:sub', removeMember);
}
