// Read cache: memory + localStorage copies for offline use.
// - travel.me            Profile
// - travel.trips         [Trip]
// - travel.trip.<id>     bundle of GET /trips/<id>
// When the network is unreachable (fetch TypeError → ApiError status 0) the cached copy
// is returned with `stale: true` and setStale(true) lets the shell show a banner.

import { api, onMutation } from './api.js';
import { onLogout } from './auth.js';

const mem = { me: null, trips: null, bundles: new Map() };
const changeListeners = new Set();
const staleListeners = new Set();
let stale = false;

function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); }
  catch { // quota: drop old trip bundles and retry once
    try { for (const key of Object.keys(localStorage)) if (key.startsWith('travel.trip.')) localStorage.removeItem(key); localStorage.setItem(k, JSON.stringify(v)); } catch { /* give up */ }
  }
}

function setStale(v) {
  if (stale === v) return;
  stale = v;
  for (const fn of staleListeners) { try { fn(v); } catch (e) { console.error(e); } }
}
export function isStale() { return stale; }
export function onStale(fn) { staleListeners.add(fn); return () => staleListeners.delete(fn); }

async function cached(key, memGet, memSet, path, refresh) {
  if (!refresh) { const m = memGet(); if (m) return m; }
  try {
    const data = await api('GET', path);
    memSet(data);
    lsSet(key, { savedAt: Date.now(), data });
    setStale(false);
    return data;
  } catch (e) {
    if (e?.status === 0) {
      const c = lsGet(key);
      if (c?.data) {
        setStale(true);
        const d = Array.isArray(c.data) ? Object.assign([...c.data], { stale: true, savedAt: c.savedAt }) : { ...c.data, stale: true, savedAt: c.savedAt };
        return d;
      }
    }
    throw e;
  }
}

export async function me({ refresh } = {}) {
  return cached('travel.me', () => mem.me, (d) => { mem.me = d; }, '/me', refresh);
}

export async function listTrips({ refresh } = {}) {
  return cached('travel.trips', () => mem.trips, (d) => { mem.trips = d; }, '/trips', refresh);
}

export async function getTrip(id, { refresh } = {}) {
  return cached(`travel.trip.${id}`, () => mem.bundles.get(id), (d) => { mem.bundles.set(id, d); },
    `/trips/${encodeURIComponent(id)}`, refresh);
}

// Last saved copy without network (for avatars on the trips list, etc.).
export function peekTrip(id) { return mem.bundles.get(id) || lsGet(`travel.trip.${id}`)?.data || null; }

export function invalidate(id) {
  if (id == null) { mem.bundles.clear(); mem.trips = null; mem.me = null; return; }
  mem.bundles.delete(id);
  mem.trips = null;
}

export function forgetTrip(id) {
  invalidate(id);
  try { localStorage.removeItem(`travel.trip.${id}`); } catch { /* ignore */ }
}

export function onChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }

onMutation((info) => {
  const m = /^\/trips\/([^/?]+)/.exec(info.path);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (info.method === 'DELETE' && info.path === `/trips/${m[1]}`) forgetTrip(id); else invalidate(id);
  } else if (info.path.startsWith('/me')) {
    mem.me = null;
    if (info.method === 'DELETE' && info.path === '/me') clearAll();
  } else {
    mem.trips = null; // e.g. POST /trips, invite accept
  }
  if (info.path.startsWith('/invites/')) mem.trips = null;
  for (const fn of changeListeners) { try { fn(info); } catch (e) { console.error(e); } }
});

export function clearAll() {
  mem.me = null; mem.trips = null; mem.bundles.clear();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === 'travel.me' || key === 'travel.trips' || key.startsWith('travel.trip.')) localStorage.removeItem(key);
    }
  } catch { /* ignore */ }
}

// Signing out wipes cached trip data from this device.
onLogout(clearAll);
