// Key builders for the single DynamoDB table (CONTRACT.md "Modelo de dados").
// Each entity builder returns the key attributes (PK, SK and GSI attrs when applicable).

export const userPK = (sub) => `USER#${sub}`;
export const tripPK = (tripId) => `TRIP#${tripId}`;

/** YYYY-MM-DD part of a date or local datetime. */
export const day = (dateOrDateTime) => String(dateOrDateTime).slice(0, 10);

/** Adds `n` days to a YYYY-MM-DD date (UTC arithmetic). */
export function addDays(date, n) {
  const d = new Date(`${day(date)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const profileKey = (sub) => ({ PK: userPK(sub), SK: 'PROFILE' });
export const tripKey = (tripId) => ({ PK: tripPK(tripId), SK: 'META' });

export const memberKeys = (tripId, sub, startDate) => ({
  PK: tripPK(tripId), SK: `MEMBER#${sub}`,
  GSI1PK: userPK(sub), GSI1SK: `TRIP#${startDate}#${tripId}`,
});

export const legKeys = (tripId, legId, departAt) => ({
  PK: tripPK(tripId), SK: `LEG#${departAt}#${legId}`,
  GSI2PK: `DAY#${day(departAt)}`, GSI2SK: `TRIP#${tripId}#LEG#${legId}`,
});

export const ticketKeys = (tripId, legId, sub, departAt) => ({
  PK: tripPK(tripId), SK: `TICKET#${legId}#${sub}`,
  GSI1PK: userPK(sub), GSI1SK: `TICKET#${departAt}#${tripId}`,
});

export const stayKeys = (tripId, stayId, checkIn) => ({
  PK: tripPK(tripId), SK: `STAY#${checkIn}#${stayId}`,
  GSI2PK: `DAY#${day(checkIn)}`, GSI2SK: `TRIP#${tripId}#STAY#${stayId}`,
});

export const activityKeys = (tripId, actId, date) => ({ PK: tripPK(tripId), SK: `ACT#${date}#${actId}` });
export const expenseKeys = (tripId, expId, date) => ({ PK: tripPK(tripId), SK: `EXP#${date}#${expId}` });
export const checklistKeys = (tripId, chkId) => ({ PK: tripPK(tripId), SK: `CHK#${chkId}` });

/** Trip document; GSI2 only when it has an expiry (alert day = expiresAt - 30 days). */
export function tripDocKeys(tripId, docId, expiresAt) {
  const k = { PK: tripPK(tripId), SK: `DOC#${docId}` };
  if (expiresAt) Object.assign(k, { GSI2PK: `DAY#${addDays(expiresAt, -30)}`, GSI2SK: `TRIP#${tripId}#DOC#${docId}` });
  return k;
}

export function userDocKeys(sub, docId, expiresAt) {
  const k = { PK: userPK(sub), SK: `DOC#${docId}` };
  if (expiresAt) Object.assign(k, { GSI2PK: `DAY#${addDays(expiresAt, -30)}`, GSI2SK: `USER#${sub}#DOC#${docId}` });
  return k;
}

export const inviteKey = (tokenHash) => ({ PK: `INVITE#${tokenHash}`, SK: 'INVITE' });

export const reminderKey = (sub, date) => ({ PK: userPK(sub), SK: `REMINDER#${date}#${sub}` });

export const KEY_ATTRS = ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK', 'ttl'];

/** Strips key/index attributes, returning the API entity. */
export function strip(item) {
  if (!item) return item;
  const out = {};
  for (const [k, v] of Object.entries(item)) if (!KEY_ATTRS.includes(k) && k !== 'type') out[k] = v;
  return out;
}
