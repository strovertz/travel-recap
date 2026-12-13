// API client. Token goes in X-Auth-Token (CloudFront OAC overwrites Authorization).
// Every non-GET request carries x-amz-content-sha256 (hex sha256 of the exact body bytes,
// or of the empty string when there is no body) because the Lambda URL behind OAC requires it.

import { getConfig, loadConfig, getToken, refresh, logout } from './auth.js';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message || code || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'error';
    this.details = details;
  }
  get offline() { return this.status === 0; }
}

const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const mutationListeners = new Set();

export function onMutation(fn) { mutationListeners.add(fn); return () => mutationListeners.delete(fn); }
function emitMutation(info) { for (const fn of mutationListeners) { try { fn(info); } catch (e) { console.error(e); } } }

async function sha256Hex(data) {
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function send(method, path, bodyBytes) {
  const cfg = getConfig() || await loadConfig();
  const headers = { Accept: 'application/json' };
  const token = await getToken();
  if (token) headers['X-Auth-Token'] = token;
  if (method !== 'GET' && method !== 'HEAD') {
    headers['x-amz-content-sha256'] = bodyBytes ? await sha256Hex(bodyBytes) : EMPTY_SHA;
    if (bodyBytes) headers['Content-Type'] = 'application/json';
  }
  try {
    return await fetch(`${cfg.apiBase}${path}`, { method, headers, body: bodyBytes || undefined, cache: 'no-store' });
  } catch (e) {
    throw new ApiError(0, 'network', e?.message || 'network error');
  }
}

async function parseError(res) {
  let code = 'internal', message = res.statusText, details;
  try {
    const j = await res.json();
    if (j?.error) { code = j.error.code || code; message = j.error.message || message; details = j.error.details; }
  } catch { /* non-JSON body */ }
  if (!code || code === 'internal') {
    code = { 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'too_large', 429: 'rate_limited' }[res.status] || code;
  }
  return new ApiError(res.status, code, message, details);
}

// path relative to apiBase, e.g. '/trips'. Returns parsed JSON or null (204/empty).
export async function api(method, path, body) {
  method = method.toUpperCase();
  const bytes = body === undefined ? null : new TextEncoder().encode(JSON.stringify(body));
  let res = await send(method, path, bytes);
  if (res.status === 401) {
    let ok = false;
    try { ok = await refresh(); } catch { ok = false; }
    if (ok) res = await send(method, path, bytes);
    if (res.status === 401) {
      const err = await parseError(res);
      logout();
      throw err;
    }
  }
  if (!res.ok) throw await parseError(res);
  let data = null;
  if (res.status !== 204) {
    const text = await res.text();
    if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  }
  if (method !== 'GET' && method !== 'HEAD') emitMutation({ method, path, body, data });
  return data;
}

// PUT a File/Blob to a pre-signed URL ({ url, method, headers }).
export async function uploadFile(upload, file) {
  if (!upload?.url) throw new ApiError(400, 'bad_request', 'missing upload url');
  let res;
  try {
    res = await fetch(upload.url, { method: upload.method || 'PUT', headers: upload.headers || {}, body: file });
  } catch (e) {
    throw new ApiError(0, 'network', e?.message || 'upload failed');
  }
  if (!res.ok) throw new ApiError(res.status, res.status === 413 ? 'too_large' : 'upload_failed', `upload failed: ${res.status}`);
  return true;
}
