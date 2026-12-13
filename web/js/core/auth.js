// Authentication.
//
// cognito mode: Hosted UI, authorization code + PKCE (S256), public client (no secret).
//   - id/access tokens + expiry live in sessionStorage ('travel.session'): gone when the tab closes.
//   - the refresh token lives in localStorage ('travel.rt') so the user stays signed in across
//     tabs/restarts. Tradeoff: anything able to run script on this origin (XSS) could read it.
//     Mitigations: strict CSP (script-src 'self', no inline), no third-party scripts, no innerHTML,
//     Cognito refresh-token expiry/revocation, and logout() wipes it. Users on shared devices
//     should sign out.
// dev mode: token 'dev:<sub>:<email>:<name>' chosen on a local login screen (never in prod).

const SESSION_KEY = 'travel.session';
const RT_KEY = 'travel.rt';
const DEV_KEY = 'travel.dev';
const PKCE_KEY = 'travel.pkce';
const RETURN_KEY = 'travel.return';

let config = null;
let session = null; // { idToken, accessToken, expiresAt }
let refreshTimer = null;
let refreshing = null;
const listeners = new Set();

export function onAuthChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) { try { fn(isLoggedIn()); } catch (e) { console.error(e); } } }

export async function loadConfig() {
  if (config) return config;
  try {
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('config ' + res.status);
    config = await res.json();
  } catch (e) {
    // Offline with a service worker cache miss, or missing file: fall back to a cached copy.
    const cached = localStorage.getItem('travel.config');
    if (cached) config = JSON.parse(cached);
    else throw e;
  }
  config.apiBase = (config.apiBase || '/api').replace(/\/$/, '');
  config.auth = config.auth || { mode: 'dev' };
  try { localStorage.setItem('travel.config', JSON.stringify(config)); } catch { /* ignore */ }
  return config;
}

export function getConfig() { return config; }
export function mode() { return config?.auth?.mode || 'dev'; }

// ---------- helpers ----------
function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomString(n = 48) { return b64url(crypto.getRandomValues(new Uint8Array(n))); }
async function sha256b64url(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return b64url(new Uint8Array(d));
}
export function decodeJwt(token) {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(atob(p).split('').map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
    return JSON.parse(json);
  } catch { return null; }
}

function saveSession(s) {
  session = s;
  if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); else sessionStorage.removeItem(SESSION_KEY);
  scheduleRefresh();
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  if (!session?.expiresAt || mode() !== 'cognito') return;
  const ms = session.expiresAt - Date.now() - 120_000; // 2 min before expiry
  refreshTimer = setTimeout(() => { refresh().catch(() => {}); }, Math.max(5_000, ms));
}

// ---------- public API ----------

// Call once at startup (after loadConfig). Handles the ?code= redirect.
export async function init() {
  await loadConfig();
  if (mode() === 'dev') {
    const dev = localStorage.getItem(DEV_KEY);
    session = dev ? { idToken: dev, expiresAt: null } : null;
    return;
  }
  const url = new URL(location.href);
  const code = url.searchParams.get('code');
  const err = url.searchParams.get('error');
  if (code || err) {
    const pk = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null');
    sessionStorage.removeItem(PKCE_KEY);
    const ret = pk?.returnHash || '#/';
    history.replaceState(null, '', url.pathname + ret);
    if (code && pk && url.searchParams.get('state') === pk.state) {
      await exchange({ grant_type: 'authorization_code', code, code_verifier: pk.verifier, redirect_uri: config.auth.redirectUri });
      emit();
      return;
    }
    console.warn('auth: login callback rejected', err || 'state mismatch');
  }
  const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
  if (s?.idToken && s.expiresAt > Date.now() + 30_000) { session = s; scheduleRefresh(); return; }
  if (localStorage.getItem(RT_KEY)) await refresh().catch(() => {});
}

async function exchange(params) {
  const { domain, clientId } = config.auth;
  const body = new URLSearchParams({ client_id: clientId, ...params });
  const res = await fetch(`${domain.replace(/\/$/, '')}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) { localStorage.removeItem(RT_KEY); saveSession(null); }
    throw new Error('token exchange failed: ' + res.status);
  }
  const j = await res.json();
  if (j.refresh_token) localStorage.setItem(RT_KEY, j.refresh_token);
  const claims = decodeJwt(j.id_token);
  const expiresAt = claims?.exp ? claims.exp * 1000 : Date.now() + (j.expires_in || 3600) * 1000;
  saveSession({ idToken: j.id_token, accessToken: j.access_token, expiresAt });
}

export function isLoggedIn() {
  if (!session?.idToken) return false;
  return mode() === 'dev' || session.expiresAt > Date.now();
}

// Returns a valid ID token (refreshing if close to expiry), or null.
export async function getToken() {
  if (mode() === 'dev') return session?.idToken || null;
  if (session?.idToken && session.expiresAt > Date.now() + 60_000) return session.idToken;
  if (localStorage.getItem(RT_KEY)) {
    try { await refresh(); } catch { return session?.idToken || null; }
  }
  return session?.idToken || null;
}

// Refresh tokens. Resolves true on success. Concurrent callers share one request.
export function refresh() {
  if (mode() === 'dev') return Promise.resolve(!!session);
  if (refreshing) return refreshing;
  const rt = localStorage.getItem(RT_KEY);
  if (!rt) return Promise.resolve(false);
  refreshing = exchange({ grant_type: 'refresh_token', refresh_token: rt })
    .then(() => true)
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Identity from the current token: { sub, email, name }.
export function identity() {
  if (!session?.idToken) return null;
  if (mode() === 'dev') {
    const [, sub, email, ...rest] = session.idToken.split(':');
    return { sub, email, name: rest.join(':') };
  }
  const c = decodeJwt(session.idToken) || {};
  return { sub: c.sub, email: c.email, name: c.name || c.email };
}

// cognito: redirect to the Hosted UI. dev: caller shows the dev login view instead.
export async function login(returnHash = location.hash || '#/') {
  await loadConfig();
  if (mode() === 'dev') return false;
  const { domain, clientId, redirectUri } = config.auth;
  const verifier = randomString(48);
  const state = randomString(16);
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, returnHash }));
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
    scope: 'openid email profile', state,
    code_challenge: await sha256b64url(verifier), code_challenge_method: 'S256',
  });
  location.assign(`${domain.replace(/\/$/, '')}/oauth2/authorize?${q}`);
  return true;
}

export function devLogin({ sub, email, name }) {
  // Header values must be ISO-8859-1 and ':' separates fields: strip both risks.
  const clean = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/:/g, ' ').trim();
  const token = `dev:${clean(sub)}:${clean(email)}:${clean(name)}`;
  localStorage.setItem(DEV_KEY, token);
  session = { idToken: token, expiresAt: null };
  emit();
}

export function rememberReturn(hash) { if (hash) sessionStorage.setItem(RETURN_KEY, hash); }
export function takeReturn() { const r = sessionStorage.getItem(RETURN_KEY); sessionStorage.removeItem(RETURN_KEY); return r; }

const logoutHooks = new Set();
export function onLogout(fn) { logoutHooks.add(fn); }

export function logout() {
  clearTimeout(refreshTimer);
  for (const fn of logoutHooks) { try { fn(); } catch (e) { console.error(e); } }
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(RT_KEY);
  localStorage.removeItem(DEV_KEY);
  session = null;
  if (mode() === 'cognito' && config?.auth?.domain) {
    const { domain, clientId, logoutUri } = config.auth;
    const q = new URLSearchParams({ client_id: clientId, logout_uri: logoutUri });
    location.assign(`${domain.replace(/\/$/, '')}/logout?${q}`);
    return;
  }
  emit();
  location.hash = '#/';
}
