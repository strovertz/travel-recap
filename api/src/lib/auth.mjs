// Authentication: identity from the `x-auth-token` header.
// AUTH_MODE=cognito (default): Cognito ID token verified with aws-jwt-verify.
// AUTH_MODE=dev: token `dev:<sub>:<email>:<name>` accepted without verification.
import { unauthorized } from './errors.mjs';
import { SUB_RE } from './validate.mjs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

/** Parses a dev token. Returns { sub, email, name, username } or null. */
export function parseDevToken(token) {
  if (typeof token !== 'string' || !token.startsWith('dev:') || token.length > 400) return null;
  const parts = token.split(':');
  if (parts.length < 4) return null;
  const sub = parts[1];
  const email = parts[2];
  const name = parts.slice(3).join(':').trim();
  if (!SUB_RE.test(sub) || !EMAIL_RE.test(email)) return null;
  return { sub, email: email.toLowerCase(), name: (name || email.split('@')[0]).slice(0, 120), username: sub };
}

let verifierPromise;
function verifier() {
  if (!verifierPromise) {
    verifierPromise = import('aws-jwt-verify').then(({ CognitoJwtVerifier }) =>
      CognitoJwtVerifier.create({
        userPoolId: process.env.USER_POOL_ID,
        clientId: process.env.USER_POOL_CLIENT_ID,
        tokenUse: 'id',
      }));
  }
  return verifierPromise;
}

/** Resolves the identity for a request, or throws 401. */
export async function authenticate(headers = {}) {
  const token = headers['x-auth-token'];
  if (!token) throw unauthorized();
  const mode = process.env.AUTH_MODE === 'dev' ? 'dev' : 'cognito';
  if (mode === 'dev') {
    const id = parseDevToken(token);
    if (!id) throw unauthorized('Invalid token');
    return id;
  }
  let payload;
  try {
    payload = await (await verifier()).verify(token);
  } catch {
    throw unauthorized('Invalid token');
  }
  const email = String(payload.email || '').toLowerCase();
  const name = String(payload.name || payload.given_name || email.split('@')[0] || 'User').slice(0, 120);
  return { sub: payload.sub, email, name, username: payload['cognito:username'] || payload.sub };
}
