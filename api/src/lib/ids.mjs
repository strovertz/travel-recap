import { randomBytes, createHash } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
export const ID_RE = /^[a-z2-7]{12}$/;

/** 12-char lowercase base32 id (60 bits of entropy). */
export function newId() {
  const bytes = randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += ALPHABET[bytes[i] & 31];
  return out;
}

export function isId(v) { return typeof v === 'string' && ID_RE.test(v); }

/** Invite token: 32 random bytes, base64url (43 chars). */
export function newToken() { return randomBytes(32).toString('base64url'); }
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function sha256hex(s) { return createHash('sha256').update(String(s)).digest('hex'); }

/** Short non-reversible hash for logs (never log raw sub/email). */
export function logHash(s) { return s ? sha256hex('travel-log:' + s).slice(0, 12) : null; }
