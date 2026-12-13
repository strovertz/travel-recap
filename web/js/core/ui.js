// Shared UI: toasts, modal forms, confirm dialogs, empty states.
import { h, clear, icon } from './dom.js';
import { t } from './i18n.js';

// ---------- toast ----------
let toastRegion;
function region() {
  if (!toastRegion || !toastRegion.isConnected) {
    toastRegion = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toastRegion);
  }
  return toastRegion;
}

export function toast(msg, kind = 'info') {
  const el = h('div', { class: ['toast', `toast-${kind}`], role: kind === 'error' ? 'alert' : null },
    h('span', {}, msg),
    h('button', { type: 'button', class: 'toast-x', 'aria-label': t('common.close'), onclick: () => el.remove() }, icon('close', 16)));
  const r = region();
  r.appendChild(el);
  while (r.children.length > 3) r.firstElementChild.remove();
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
  return el;
}

// Map an error (ApiError or other) to a user-facing message.
export function errorMessage(err) {
  if (!err) return t('err.generic');
  if (err.status === 0) return t('err.network');
  const key = `err.${err.code}`;
  const msg = t(key);
  if (msg !== key) return err.code === 'bad_request' && err.message && err.message !== 'Bad Request' ? `${msg} (${err.message})` : msg;
  return err.message || t('err.generic');
}
export function toastError(err) { console.warn(err); return toast(errorMessage(err), 'error'); }

// ---------- dialogs ----------
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Opens a modal <dialog>. build(dialog, close) returns the content. Resolves with the close value.
export function openDialog({ title, build, className, labelledBy }) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const titleId = labelledBy || `dlg-${Math.random().toString(36).slice(2, 8)}`;
    const dlg = h('dialog', { class: ['dlg', className], 'aria-labelledby': titleId });
    let result;
    const close = (value) => { result = value; if (dlg.open) dlg.close(); };
    const head = h('div', { class: 'dlg-head' },
      h('h2', { id: titleId }, title || ''),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('common.close'), onclick: () => close(null) }, icon('close')));
    dlg.append(head, build(dlg, close));
    // Focus trap (showModal already makes the page inert; this keeps Tab inside the dialog).
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    dlg.addEventListener('cancel', () => { result = null; }); // Esc
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(null); }); // backdrop
    dlg.addEventListener('close', () => {
      dlg.remove();
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
      resolve(result ?? null);
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    const auto = dlg.querySelector('[autofocus]') || dlg.querySelector('.dlg-body ' + FOCUSABLE.split(',').join(', .dlg-body ')) || dlg.querySelector(FOCUSABLE);
    auto?.focus();
  });
}

let fieldSeq = 0;

function buildField(f, values) {
  const id = `f${++fieldSeq}-${f.name}`;
  const v = values?.[f.name] ?? f.value;
  const hintId = f.hint ? `${id}-hint` : null;
  const common = { id, name: f.name, required: !!f.required, 'aria-describedby': hintId,
    placeholder: f.placeholder, maxlength: f.maxlength, autocomplete: f.autocomplete || 'off', inputmode: f.inputmode, pattern: f.pattern };
  const label = h('label', { for: id }, f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null);
  const hint = f.hint ? h('small', { class: 'hint', id: hintId }, f.hint) : null;
  let control, get;

  switch (f.type) {
    case 'textarea':
      control = h('textarea', { ...common, rows: f.rows || 3, maxlength: f.maxlength || 1000 });
      control.value = v ?? '';
      get = () => control.value.trim();
      break;
    case 'select': {
      control = h('select', common,
        (f.required ? [] : [h('option', { value: '' }, f.emptyLabel || '—')]),
        (f.options || []).map((o) => h('option', { value: o.value }, o.label ?? o.value)));
      if (v != null) control.value = String(v);
      get = () => control.value;
      break;
    }
    case 'checkbox': {
      control = h('input', { ...common, type: 'checkbox', checked: !!v, required: false, autocomplete: null });
      get = () => control.checked;
      return { el: h('div', { class: 'field field-check' }, h('label', { for: id, class: 'check' }, control, h('span', {}, f.label)), hint), get, control };
    }
    case 'members': {
      const sel = new Set(Array.isArray(v) ? v : []);
      const boxes = (f.options || []).map((o, i) => {
        const cid = `${id}-${i}`;
        const cb = h('input', { type: 'checkbox', id: cid, value: o.value, checked: sel.has(o.value) });
        return { cb, el: h('label', { for: cid, class: 'check member-check' }, cb, h('span', { class: 'avatar sm', 'aria-hidden': 'true' }, initials(o.label)), h('span', {}, o.label)) };
      });
      const fs = h('fieldset', { class: 'field field-members', 'aria-describedby': hintId },
        h('legend', {}, f.label), boxes.length ? boxes.map((b) => b.el) : h('p', { class: 'mut small' }, '—'), hint);
      get = () => boxes.filter((b) => b.cb.checked).map((b) => b.cb.value);
      return { el: fs, get, control: boxes[0]?.cb };
    }
    case 'file':
      control = h('input', { ...common, type: 'file', accept: f.accept, autocomplete: null });
      get = () => control.files?.[0] || null;
      break;
    case 'number':
      control = h('input', { ...common, type: 'number', min: f.min, max: f.max, step: f.step ?? 'any', inputmode: f.inputmode || 'decimal' });
      control.value = v ?? '';
      get = () => (control.value === '' ? null : Number(control.value));
      break;
    default: { // text, date, datetime-local, email, url, time, ...
      const type = f.type || 'text';
      let listId = null, list = null;
      if (Array.isArray(f.suggestions) && f.suggestions.length) {
        listId = `${id}-list`;
        list = h('datalist', { id: listId }, f.suggestions.map((s) => h('option', { value: s })));
      }
      control = h('input', { ...common, type, min: f.min, max: f.max, step: f.step, list: listId,
        maxlength: f.maxlength || (['text', 'email', 'url', 'search'].includes(type) ? 120 : null) });
      control.value = v ?? '';
      get = () => control.value.trim();
      if (list) return { el: h('div', { class: 'field' }, label, control, list, hint), get, control };
    }
  }
  return { el: h('div', { class: ['field', f.wide && 'wide'] }, label, control, hint), get, control };
}

// Promise<object|null>. Extra (optional) options: validate(values) → error string | null, danger, extra (Node).
export function openForm({ title, fields = [], submitLabel, values = {}, validate, extra, onDelete, deleteLabel }) {
  return openDialog({
    title,
    className: 'dlg-form',
    build: (dlg, close) => {
      const built = fields.map((f) => ({ f, ...buildField(f, values) }));
      const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const collect = () => Object.fromEntries(built.map((b) => [b.f.name, b.get()]));
      const form = h('form', { class: 'dlg-body form', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        err.hidden = true;
        for (const b of built) {
          if (b.f.type === 'members' || b.f.type === 'checkbox') continue;
          if (b.control && !b.control.checkValidity()) { b.control.reportValidity(); b.control.focus(); return; }
        }
        const vals = collect();
        const msg = validate ? await validate(vals) : null;
        if (msg) { err.textContent = msg; err.hidden = false; return; }
        close(vals);
      } },
      extra || null,
      h('div', { class: 'grid-fields' }, built.map((b) => b.el)),
      err,
      h('div', { class: 'dlg-actions' },
        onDelete ? h('button', { type: 'button', class: 'btn danger ghost', onclick: async () => { if (await onDelete()) close(null); } }, icon('trash', 18), deleteLabel || t('common.delete')) : null,
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, t('common.cancel')),
        h('button', { type: 'submit', class: 'btn pri' }, submitLabel || t('common.save'))));
      return form;
    },
  });
}

export function confirmDialog(message, { okLabel, danger = true, title } = {}) {
  return openDialog({
    title: title || t('common.confirm'),
    className: 'dlg-confirm',
    build: (dlg, close) => h('div', { class: 'dlg-body' },
      h('p', {}, message),
      h('div', { class: 'dlg-actions' },
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', autofocus: true, onclick: () => close(false) }, t('common.cancel')),
        h('button', { type: 'button', class: ['btn', danger ? 'danger' : 'pri'], onclick: () => close(true) }, okLabel || t('common.confirm')))),
  }).then((v) => v === true);
}

export function emptyState(text, actionLabel, onAction) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-art', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
    h('p', {}, text),
    actionLabel && onAction ? h('button', { type: 'button', class: 'btn pri', onclick: onAction }, icon('plus', 18), actionLabel) : null);
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+|@/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function spinner() { return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), t('common.loading')); }

export function errorBox(err, onRetry) {
  return h('div', { class: 'errbox', role: 'alert' }, h('p', {}, errorMessage(err)),
    onRetry ? h('button', { type: 'button', class: 'btn', onclick: onRetry }, t('common.retry')) : null);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('common.copied'), 'ok'); return true; }
  catch {
    const ta = h('textarea', { class: 'sr-only', readonly: true }); ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); if (ok) toast(t('common.copied'), 'ok'); return ok;
  }
}

// Run an async action with a busy button and error toast. Returns the result or undefined.
export async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  try { return await fn(); }
  catch (e) { toastError(e); return undefined; }
  finally { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
}

export { clear };
