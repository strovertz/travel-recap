// Shared helpers for web-features modules (no dependencies beyond core).
import { h } from '../core/dom.js';
import { lang, t } from '../core/i18n.js';
import { openDialog, errorMessage } from '../core/ui.js';

/** Assign DOM properties (checked, disabled, value...) after h() so booleans are never stringified. */
export function props(el, obj) {
  for (const [k, v] of Object.entries(obj)) el[k] = v;
  return el;
}

/** Local "today" as YYYY-MM-DD. */
export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Date part of YYYY-MM-DD or YYYY-MM-DDTHH:mm. */
export const dayOf = (s) => (typeof s === 'string' ? s.slice(0, 10) : '');
/** Time part HH:mm or '' */
export const timeOf = (s) => (typeof s === 'string' && s.length >= 16 ? s.slice(11, 16) : '');

function parseDay(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function addDays(iso, n) {
  const d = parseDay(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diffDays(a, b) {
  return Math.round((parseDay(b) - parseDay(a)) / 86400000);
}
export function dayRange(start, end, max = 400) {
  const out = [];
  if (!start || !end || end < start) return start ? [start] : out;
  for (let d = start; d <= end && out.length < max; d = addDays(d, 1)) out.push(d);
  return out;
}
export const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s);

/** Short timezone label ("WET", "GMT-3") for an IANA zone at a given local date; falls back to the city name. */
export function tzLabel(tz, isoDay) {
  if (!tz) return '';
  try {
    const when = isoDay ? new Date(`${dayOf(isoDay)}T12:00:00Z`) : new Date();
    const part = new Intl.DateTimeFormat(lang() === 'pt' ? 'pt-BR' : 'en-US', { timeZone: tz, timeZoneName: 'short' })
      .formatToParts(when).find((p) => p.type === 'timeZoneName');
    if (part && part.value) return part.value;
  } catch { /* invalid zone */ }
  return String(tz).split('/').pop().replace(/_/g, ' ');
}

/** Money helpers in integer cents. */
export const toCents = (n) => Math.round(Number(n || 0) * 100);
export const fromCents = (c) => Math.round(c) / 100;

/** Split `amount` equally among subs (cent-exact; remainder spread over the first members). */
export function equalSplit(amount, subs) {
  const total = toCents(amount);
  if (!subs.length) return [];
  const base = Math.trunc(total / subs.length);
  let rem = total - base * subs.length;
  return subs.map((sub) => {
    let c = base;
    if (rem > 0) { c += 1; rem -= 1; } else if (rem < 0) { c -= 1; rem += 1; }
    return { sub, amount: fromCents(c) };
  });
}

/** Map sub -> display name from bundle members (falls back to the sub). */
export function memberNames(bundle) {
  const map = new Map();
  for (const m of (bundle && bundle.members) || []) map.set(m.sub, m.name || m.email || m.sub);
  return (sub) => map.get(sub) || (sub ? t('f.formerMember') : '—');
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  const loc = lang() === 'pt' ? 'pt-BR' : 'en-US';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${new Intl.NumberFormat(loc, { maximumFractionDigits: 0 }).format(v / 1024)} KB`;
  return `${new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }).format(v / 1048576)} MB`;
}

export function errMsg(err) {
  if (err && err.name === 'TypeError') return errorMessage({ status: 0 });
  return errorMessage(err);
}

let seq = 0;
export const uid = (p = 'f') => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
export function randomId(n = 12) {
  const abc = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => abc[b & 31]).join('');
}

/* ---------- inline SVG icons (stroke style, 24x24) ---------- */
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  flight: 'M10.5 21l1.5-1v-5.5l8 2.5v-2l-8-5V4.5a1.5 1.5 0 0 0-3 0V10l-8 5v2l8-2.5V20l1.5 1z',
  train: 'M6 3h12a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM4 10h16M8 14.5h.01M16 14.5h.01M7 21l2-3M17 21l-2-3',
  bus: 'M5 4h14a1 1 0 0 1 1 1v12H4V5a1 1 0 0 1 1-1zM4 11h16M7 17v3M17 17v3M7.5 14h.01M16.5 14h.01',
  car: 'M3 16v-4l2-5h14l2 5v4zM3 16v2h3v-2M18 16v2h3v-2M7 13h.01M17 13h.01',
  boat: 'M3 17l2 3h14l2-3zM5 17V11h14v6M12 11V4l5 4',
  bed: 'M3 19V6M3 14h18v5M21 14v-2a3 3 0 0 0-3-3h-8v5M6.5 11.5h.01',
  out: 'M14 4h5v16h-5M10 12h9M7 9l-3 3 3 3',
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  passport: 'M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 17h6',
  visa: 'M4 5h16v14H4zM4 9h16M7 15h4M15 13l2 2 3-3',
  insurance: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4',
  booking: 'M5 4h14v17l-3-2-2 2-2-2-2 2-2-2-3 2zM9 9h6M9 13h6',
  ticket: 'M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3zM14 4v12',
  other: 'M7 3h7l5 5v13H7zM14 3v5h5',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6L6 18',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  install: 'M12 3v12M7 10l5 5 5-5M4 21h16',
};
export function icon(name, cls = 'f-ic') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name] || PATHS.other);
  svg.appendChild(p);
  return svg;
}

/** Icon-only button with accessible label. */
export function iconBtn(name, label, onclick, cls = '') {
  return h('button', { type: 'button', class: `icon-btn f-ibtn ${cls}`.trim(), 'aria-label': label, title: label, onclick }, icon(name));
}

/**
 * Modal editor on top of core openDialog, for forms that need live behaviour (expense split, upload progress).
 * build(body, ctl) fills the body and returns { onSubmit(): Promise<any|undefined> }.
 * Resolves with the value returned by onSubmit (undefined keeps the dialog open), or null when cancelled.
 */
export function modal({ title, submitLabel, build }) {
  return openDialog({
    title,
    className: 'dlg-form f-dlg',
    build(dlg, close) {
      const body = h('div', { class: 'grid-fields f-dlg-fields' });
      const errBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const submit = h('button', { type: 'submit', class: 'btn pri' }, submitLabel || t('f.save'));
      const cancel = h('button', { type: 'button', class: 'btn', onclick: () => { if (!busy) close(null); } }, t('f.cancel'));
      const form = h('form', { class: 'dlg-body form', novalidate: true }, body, errBox,
        h('div', { class: 'dlg-actions' }, h('span', { class: 'grow' }), cancel, submit));
      let busy = false;
      const ctl = {
        submit, dialog: dlg, invalid: false,
        setBusy(b) { busy = b; submit.disabled = b || ctl.invalid; cancel.disabled = b; submit.setAttribute('aria-busy', String(b)); },
        setValid(ok) { ctl.invalid = !ok; submit.disabled = busy || !ok; },
        error(msg) { errBox.textContent = msg || ''; errBox.hidden = !msg; },
      };
      // While saving/uploading, Esc and backdrop clicks must not close the dialog.
      dlg.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
      dlg.addEventListener('click', (e) => { if (busy && e.target === dlg) e.stopImmediatePropagation(); }, true);
      const hooks = build(body, ctl) || {};
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy || ctl.invalid) return;
        for (const el of form.querySelectorAll('input,select,textarea')) {
          if (!el.checkValidity()) { el.reportValidity(); el.focus(); return; }
        }
        ctl.error('');
        ctl.setBusy(true);
        try {
          const v = hooks.onSubmit ? await hooks.onSubmit() : true;
          if (v !== undefined) { busy = false; close(v); return; }
        } catch (err) {
          ctl.error(errMsg(err));
        }
        ctl.setBusy(false);
      });
      return form;
    },
  });
}

/** Labelled field wrapper. */
export function field(label, control, hint, wide = false) {
  const id = control.id || uid('fld');
  control.id = id;
  let hintEl = null;
  if (hint) {
    hintEl = h('small', { class: 'hint', id: `${id}-hint` }, hint);
    control.setAttribute('aria-describedby', `${id}-hint`);
  }
  return h('div', { class: ['field', wide && 'wide'] }, h('label', { for: id }, label), control, hintEl);
}

export function section(title, ...children) {
  return h('section', { class: 'f-sec' }, title ? h('h3', { class: 'f-sec-title' }, title) : null, ...children);
}

/** Progress bar (role=progressbar). */
export function bar(value, max, label, cls = '') {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const fill = h('span', { class: 'f-bar-fill' });
  fill.style.width = `${pct}%`;
  return h('div', {
    class: `f-bar ${cls}`.trim(), role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(max),
    'aria-valuenow': String(value), 'aria-label': label,
  }, fill);
}
