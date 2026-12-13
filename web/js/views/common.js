// Helpers shared by core views.
import { h, icon } from '../core/dom.js';
import { t, addStrings, fmtDate, parseLocal } from '../core/i18n.js';
import { initials } from '../core/ui.js';

addStrings({
  en: {
    'status.planning': 'Planning', 'status.booked': 'Booked', 'status.done': 'Done',
    'role.owner': 'Owner', 'role.editor': 'Editor', 'role.viewer': 'Viewer',
    'mode.flight': 'Flight', 'mode.train': 'Train', 'mode.bus': 'Bus', 'mode.car': 'Car', 'mode.boat': 'Boat',
    'trip.name': 'Trip name', 'trip.origin': 'Origin', 'trip.originHint': 'Home airport (IATA, e.g. GRU) or city',
    'trip.start': 'Start date', 'trip.end': 'End date', 'trip.currency': 'Currency', 'trip.currencyHint': '3-letter code, e.g. BRL, USD, EUR',
    'trip.status': 'Status', 'trip.endBeforeStart': 'The end date must be on or after the start date.',
    'dur.hm': '{h}h {m}m', 'dur.m': '{m}m', 'dur.local': 'local times',
    'nights.one': '{n} night', 'nights.other': '{n} nights',
    'days.one': '{n} day', 'days.other': '{n} days',
  },
  pt: {
    'status.planning': 'Planejando', 'status.booked': 'Reservada', 'status.done': 'Concluída',
    'role.owner': 'Dono', 'role.editor': 'Editor', 'role.viewer': 'Leitor',
    'mode.flight': 'Voo', 'mode.train': 'Trem', 'mode.bus': 'Ônibus', 'mode.car': 'Carro', 'mode.boat': 'Barco',
    'trip.name': 'Nome da viagem', 'trip.origin': 'Origem', 'trip.originHint': 'Aeroporto de casa (IATA, ex.: GRU) ou cidade',
    'trip.start': 'Início', 'trip.end': 'Fim', 'trip.currency': 'Moeda', 'trip.currencyHint': 'Código de 3 letras, ex.: BRL, USD, EUR',
    'trip.status': 'Status', 'trip.endBeforeStart': 'A data de fim deve ser igual ou depois do início.',
    'dur.hm': '{h}h {m}min', 'dur.m': '{m}min', 'dur.local': 'horários locais',
    'nights.one': '{n} noite', 'nights.other': '{n} noites',
    'days.one': '{n} dia', 'days.other': '{n} dias',
  },
});

export const MODES = ['flight', 'train', 'bus', 'car', 'boat'];
export const STATUSES = ['planning', 'booked', 'done'];
export const CURRENCIES = ['BRL', 'USD', 'EUR', 'GBP', 'ARS', 'CLP', 'MXN', 'JPY', 'AUD', 'CAD', 'CHF'];

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function nowLocalIso() {
  const d = new Date();
  return `${todayIso()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function daysBetween(a, b) {
  const da = parseLocal(a), db = parseLocal(b);
  if (!da || !db) return null;
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
}

export function dateRange(start, end) {
  if (!start && !end) return '';
  if (!end || start === end) return fmtDate(start);
  const s = parseLocal(start), e = parseLocal(end);
  if (s && e && s.getFullYear() === e.getFullYear()) {
    return `${fmtDate(start, { day: 'numeric', month: 'short' })} – ${fmtDate(end)}`;
  }
  return `${fmtDate(start)} – ${fmtDate(end)}`;
}

export function statusBadge(status) {
  const s = STATUSES.includes(status) ? status : 'planning';
  return h('span', { class: ['badge', `st-${s}`] }, t(`status.${s}`));
}
export function roleBadge(role) { return role ? h('span', { class: ['badge', 'role', `role-${role}`] }, t(`role.${role}`)) : null; }

export function avatar(name, { size = '', title } = {}) {
  return h('span', { class: ['avatar', size], title: title || name, 'aria-hidden': title ? null : 'true' }, initials(name));
}

export function avatarStack(members = [], max = 5) {
  if (!members.length) return null;
  const names = members.map((m) => m.name || m.email || '?');
  return h('span', { class: 'avatars', role: 'img', 'aria-label': names.join(', ') },
    members.slice(0, max).map((m) => avatar(m.name || m.email, { size: 'sm' })),
    members.length > max ? h('span', { class: 'avatar sm more', 'aria-hidden': 'true' }, `+${members.length - max}`) : null);
}

export function modeIcon(mode) { return icon(MODES.includes(mode) ? mode : 'flight', 18); }

export function memberName(bundle, sub) {
  const m = bundle?.members?.find((x) => x.sub === sub);
  return m ? (m.name || m.email || sub) : sub;
}

// --- time zones / durations ---
function tzOffsetMs(utcMs, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return asUtc - utcMs;
}
// Wall-clock 'YYYY-MM-DDTHH:mm' in IANA tz → epoch ms (null if tz invalid).
export function wallToUtc(iso, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!tz) return null;
  try {
    let off = tzOffsetMs(guess, tz);
    off = tzOffsetMs(guess - off, tz);
    return guess - off;
  } catch { return null; }
}

// Returns { minutes, exact } or null.
export function legDuration(leg) {
  if (!leg?.departAt || !leg?.arriveAt) return null;
  const a = wallToUtc(leg.departAt, leg.fromTz), b = wallToUtc(leg.arriveAt, leg.toTz);
  if (a != null && b != null) return { minutes: Math.round((b - a) / 60000), exact: true };
  const da = parseLocal(leg.departAt), db = parseLocal(leg.arriveAt);
  if (!da || !db) return null;
  return { minutes: Math.round((db - da) / 60000), exact: !!(leg.fromTz === leg.toTz && leg.fromTz) };
}
export function fmtDuration(min) {
  if (min == null || min < 0) return '';
  const hh = Math.floor(min / 60), mm = min % 60;
  return hh ? t('dur.hm', { h: hh, m: String(mm).padStart(2, '0') }) : t('dur.m', { m: mm });
}

export function timeZones() {
  try { return Intl.supportedValuesOf('timeZone'); } catch { return []; }
}

export function normPlace(s) {
  const v = String(s || '').trim();
  return /^[a-z]{3}$/i.test(v) ? v.toUpperCase() : v;
}

export function sortLegs(legs = []) {
  return legs.slice().sort((a, b) => String(a.departAt || '').localeCompare(String(b.departAt || '')));
}

// Recap route: legs by departAt, chaining from/to; a break starts a new line (separate leg group).
export function recapRoute(legs = []) {
  const lines = [];
  let cur = null;
  for (const l of sortLegs(legs)) {
    const from = normPlace(l.from), to = normPlace(l.to);
    if (!from || !to) continue;
    if (cur && cur[cur.length - 1].toLowerCase() === from.toLowerCase()) cur.push(to);
    else { cur = [from, to]; lines.push(cur); }
  }
  return lines.map((s) => s.join(' > ')).join('\n');
}

export function b64urlJson(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function recapUrl(trip, legs) {
  const year = Number(String(trip?.startDate || '').slice(0, 4)) || new Date().getFullYear();
  return `/recap/#trip=${b64urlJson({ name: trip?.name || '', year, route: recapRoute(legs) })}`;
}

export function tripFields(me, trip = {}) {
  return [
    { name: 'name', label: t('trip.name'), type: 'text', required: true, maxlength: 120, wide: true },
    { name: 'origin', label: t('trip.origin'), type: 'text', maxlength: 120, hint: t('trip.originHint') },
    { name: 'status', label: t('trip.status'), type: 'select', required: true, options: STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })) },
    { name: 'startDate', label: t('trip.start'), type: 'date', required: true },
    { name: 'endDate', label: t('trip.end'), type: 'date', required: true },
    { name: 'currency', label: t('trip.currency'), type: 'text', required: true, maxlength: 3, pattern: '[A-Za-z]{3}', suggestions: CURRENCIES, hint: t('trip.currencyHint') },
  ];
}
export function tripDefaults(me) {
  return { status: 'planning', currency: me?.currency || 'USD', origin: me?.homeIata || '' };
}
export function cleanTrip(v) {
  return { ...v, origin: normPlace(v.origin), currency: String(v.currency || '').toUpperCase() };
}
export function validateTrip(v) {
  return v.startDate && v.endDate && v.endDate < v.startDate ? t('trip.endBeforeStart') : null;
}

export function sectionHead(title, ...actions) {
  return h('div', { class: 'sec-head' }, h('h2', {}, title), h('div', { class: 'sec-actions' }, actions));
}
