// Scheduled reminders Lambda (EventBridge, daily 12:00 UTC = 09:00 America/Sao_Paulo).
// See CONTRACT.md "Lembretes (jobs)". Never logs e-mail addresses, names or item contents.

import * as defaultDb from '../lib/db.mjs';
import * as defaultMail from '../lib/mail.mjs';
import { addDays, profileKey, tripKey, reminderKey, tripPK } from '../lib/keys.mjs';
import { renderReminderEmail } from './templates.mjs';

export const TIME_ZONE = 'America/Sao_Paulo';
export const LEG_DAYS = [1, 7];
const DEFAULT_REMINDERS = { email: true, legDays: [1, 7], docDays: 30 };
const TTL_SECONDS = 3 * 24 * 3600;

/** Today's date (YYYY-MM-DD) in America/Sao_Paulo. */
export function todayInSaoPaulo(now = new Date()) {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const tripIdOf = (item) => (item.tripId && item.PK === tripPK(item.tripId) ? item.tripId : String(item.PK).replace(/^TRIP#/, ''));

function remindersOf(profile) {
  const r = { ...DEFAULT_REMINDERS, ...(profile?.reminders || {}) };
  if (!Array.isArray(r.legDays)) r.legDays = DEFAULT_REMINDERS.legDays;
  return r;
}

/**
 * Pure-ish core, with injectable dependencies.
 * db: { query, get, put|putIfNotExists, del } as in lib/db.mjs; mail: { sendMail }.
 * Returns { users, emails, skipped }:
 *   users   = distinct users with at least one pending reminder item
 *   emails  = e-mails sent
 *   skipped = users skipped (already reminded today, opted out, or no address)
 */
export async function runReminders({ today = todayInSaoPaulo(), db = defaultDb, mail = defaultMail, appUrl = process.env.APP_URL || '', now = Date.now() } = {}) {
  const tripCache = new Map(); // tripId -> { trip, members } | null
  const profileCache = new Map();

  async function loadTrip(tripId) {
    if (!tripCache.has(tripId)) {
      tripCache.set(tripId, (async () => {
        const trip = await db.get(tripKey(tripId));
        if (!trip) return null;
        const members = await db.query({ pk: tripPK(tripId), skBeginsWith: 'MEMBER#' });
        return { trip, members };
      })());
    }
    return tripCache.get(tripId);
  }
  async function loadProfile(sub) {
    if (!profileCache.has(sub)) profileCache.set(sub, db.get(profileKey(sub)));
    return profileCache.get(sub);
  }

  // perUser: sub -> { member (fallback contact), entries: [{ tripId, tripName, kind, days, data }] }
  const perUser = new Map();
  const add = (sub, contact, entry) => {
    if (!sub) return;
    if (!perUser.has(sub)) perUser.set(sub, { contact, entries: [] });
    const u = perUser.get(sub);
    if (!u.contact && contact) u.contact = contact;
    u.entries.push(entry);
  };

  // Legs and stays departing / checking in today + d.
  for (const d of LEG_DAYS) {
    const items = await db.query({ index: 'GSI2', pk: `DAY#${addDays(today, d)}` });
    for (const it of items) {
      if (it.type !== 'leg' && it.type !== 'stay') continue;
      const tripId = tripIdOf(it);
      const t = await loadTrip(tripId);
      if (!t || t.trip.status === 'done') continue;
      for (const m of t.members) {
        add(m.sub, m, { tripId, tripName: t.trip.name, kind: it.type, days: d, data: it });
      }
    }
  }

  // Documents whose alert day (expiresAt - 30 days) is today. Only the holder (ownerSub) is notified.
  const docs = await db.query({ index: 'GSI2', pk: `DAY#${today}` });
  for (const it of docs) {
    if (it.type !== 'document' || !it.expiresAt) continue;
    if (String(it.PK).startsWith('USER#')) {
      const owner = it.ownerSub || String(it.PK).slice(5);
      add(owner, null, { tripId: null, tripName: null, kind: 'doc', data: it });
      continue;
    }
    const tripId = tripIdOf(it);
    const t = await loadTrip(tripId);
    if (!t || t.trip.status === 'done') continue;
    const member = t.members.find((m) => m.sub === it.ownerSub);
    if (!member) continue; // holder left the trip
    add(it.ownerSub, member, { tripId, tripName: t.trip.name, kind: 'doc', data: it });
  }

  const summary = { users: perUser.size, emails: 0, skipped: 0 };

  for (const [sub, u] of perUser) {
    const profile = await loadProfile(sub);
    const prefs = remindersOf(profile);
    const entries = u.entries.filter((e) => e.kind === 'doc' || prefs.legDays.includes(e.days));
    const to = profile?.email || u.contact?.email;
    if (!prefs.email || !entries.length || !to) { summary.skipped++; continue; }

    const marker = { ...reminderKey(sub, today), type: 'reminder', ttl: Math.floor(now / 1000) + TTL_SECONDS };
    const fresh = db.putIfNotExists
      ? await db.putIfNotExists(marker)
      : await db.put(marker, { ifNotExists: true }).then(() => true, (e) => { if (db.isConditionFailed?.(e)) return false; throw e; });
    if (!fresh) { summary.skipped++; continue; }

    const lang = profile?.lang === 'en' ? 'en' : 'pt';
    const name = profile?.name || u.contact?.name || '';
    const groups = groupEntries(entries);
    const msg = renderReminderEmail({ lang, name, groups, appUrl });
    try {
      await mail.sendMail({ to, ...msg });
      summary.emails++;
    } catch (err) {
      // Release the marker so a retry of the run can send it.
      await db.del(reminderKey(sub, today)).catch(() => {});
      console.error(JSON.stringify({ msg: 'reminder send failed', error: err?.name || 'Error' }));
      throw err;
    }
  }
  return summary;
}

/** Groups entries by trip (personal docs last), sorting items by date and de-duplicating. */
function groupEntries(entries) {
  const groups = new Map();
  const seen = new Set();
  for (const e of entries) {
    const dedupe = `${e.data.PK}|${e.data.SK}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const k = e.tripId ?? '';
    if (!groups.has(k)) groups.set(k, { tripId: e.tripId, tripName: e.tripName, items: [] });
    groups.get(k).items.push({ kind: e.kind, days: e.days, data: e.data });
  }
  const dateOf = (i) => String(i.kind === 'leg' ? i.data.departAt : i.kind === 'stay' ? i.data.checkIn : i.data.expiresAt);
  const out = [...groups.values()];
  for (const g of out) g.items.sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
  return out.sort((a, b) => (a.tripId === null) - (b.tripId === null) || String(a.tripName).localeCompare(String(b.tripName)));
}

export async function handler(event = {}) {
  const today = typeof event.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.today) ? event.today : todayInSaoPaulo();
  const summary = await runReminders({ today });
  console.log(JSON.stringify({ msg: 'reminders done', today, ...summary }));
  return summary;
}
