// i18n: flat key → string tables for 'en' and 'pt'. Anyone can addStrings().

const STR = { en: {}, pt: {} };
const listeners = new Set();
let current = detect();

function detect() {
  try {
    const l = localStorage.getItem('travel.lang');
    if (l === 'en' || l === 'pt') return l;
  } catch { /* ignore */ }
  return /^pt/i.test(navigator.language || '') ? 'pt' : 'en';
}

export function lang() { return current; }
export function locale() { return current === 'pt' ? 'pt-BR' : 'en-US'; }

export function setLang(l) {
  if (l !== 'en' && l !== 'pt') return;
  try { localStorage.setItem('travel.lang', l); } catch { /* ignore */ }
  if (l === current) return;
  current = l;
  document.documentElement.lang = locale();
  for (const fn of listeners) { try { fn(l); } catch (e) { console.error(e); } }
}

export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function addStrings(tables = {}) {
  for (const l of ['en', 'pt']) if (tables[l]) Object.assign(STR[l], tables[l]);
}

export function t(key, vars) {
  let s = STR[current][key] ?? STR.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  return s;
}

// Plural helper: looks up `${key}.one` / `${key}.other`, interpolating {n}.
export function tn(key, n, vars = {}) {
  return t(`${key}.${n === 1 ? 'one' : 'other'}`, { n, ...vars });
}

// Pick from a { en, pt } label object (used by registered tabs/sections).
export function pick(label) {
  if (label == null) return '';
  if (typeof label === 'string') return label;
  return label[current] ?? label.en ?? Object.values(label)[0] ?? '';
}

// Parses YYYY-MM-DD or YYYY-MM-DDTHH:mm as a *local wall time* (no timezone shift).
export function parseLocal(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) { const d = new Date(iso); return isNaN(d) ? null : d; }
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
}

export function fmtDate(iso, opts) {
  const d = parseLocal(iso);
  if (!d) return '';
  const hasTime = /T\d{2}:\d{2}/.test(iso || '');
  const o = opts || (hasTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
  try { return new Intl.DateTimeFormat(locale(), o).format(d); } catch { return iso; }
}

export function fmtTime(iso) {
  const d = parseLocal(iso);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(d);
}

export function fmtMoney(amount, currency) {
  if (amount == null || amount === '' || isNaN(+amount)) return '';
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: (currency || 'USD').toUpperCase() }).format(+amount);
  } catch {
    return `${(+amount).toFixed(2)} ${currency || ''}`.trim();
  }
}

export function fmtNumber(n, opts) {
  return new Intl.NumberFormat(locale(), opts).format(n);
}

addStrings({
  en: {
    'app.name': 'travel',
    'common.save': 'Save', 'common.cancel': 'Cancel', 'common.close': 'Close', 'common.delete': 'Delete',
    'common.edit': 'Edit', 'common.add': 'Add', 'common.ok': 'OK', 'common.confirm': 'Confirm',
    'common.loading': 'Loading…', 'common.retry': 'Try again', 'common.optional': 'optional',
    'common.yes': 'Yes', 'common.no': 'No', 'common.none': '—', 'common.back': 'Back',
    'common.saved': 'Saved', 'common.deleted': 'Deleted', 'common.notes': 'Notes', 'common.currency': 'Currency',
    'common.price': 'Price', 'common.copy': 'Copy', 'common.copied': 'Copied', 'common.share': 'Share',
    'common.required': 'Required field',
    'err.generic': 'Something went wrong. Please try again.',
    'err.network': 'No connection. Check your network and try again.',
    'err.unauthorized': 'Your session expired. Please sign in again.',
    'err.forbidden': 'You don’t have permission to do that.',
    'err.not_found': 'Not found. It may have been deleted.',
    'err.conflict': 'That conflicts with the current data. Refresh and try again.',
    'err.too_large': 'That’s too large.',
    'err.rate_limited': 'Too many requests. Wait a moment and try again.',
    'err.bad_request': 'Some fields are invalid.',
    'err.offlineWrite': 'You’re offline. Changes can’t be saved right now.',
  },
  pt: {
    'app.name': 'travel',
    'common.save': 'Salvar', 'common.cancel': 'Cancelar', 'common.close': 'Fechar', 'common.delete': 'Apagar',
    'common.edit': 'Editar', 'common.add': 'Adicionar', 'common.ok': 'OK', 'common.confirm': 'Confirmar',
    'common.loading': 'Carregando…', 'common.retry': 'Tentar de novo', 'common.optional': 'opcional',
    'common.yes': 'Sim', 'common.no': 'Não', 'common.none': '—', 'common.back': 'Voltar',
    'common.saved': 'Salvo', 'common.deleted': 'Apagado', 'common.notes': 'Notas', 'common.currency': 'Moeda',
    'common.price': 'Preço', 'common.copy': 'Copiar', 'common.copied': 'Copiado', 'common.share': 'Compartilhar',
    'common.required': 'Campo obrigatório',
    'err.generic': 'Algo deu errado. Tente de novo.',
    'err.network': 'Sem conexão. Verifique a rede e tente de novo.',
    'err.unauthorized': 'Sua sessão expirou. Entre de novo.',
    'err.forbidden': 'Você não tem permissão para isso.',
    'err.not_found': 'Não encontrado. Pode ter sido apagado.',
    'err.conflict': 'Conflito com os dados atuais. Atualize e tente de novo.',
    'err.too_large': 'Grande demais.',
    'err.rate_limited': 'Muitas requisições. Aguarde um pouco e tente de novo.',
    'err.bad_request': 'Alguns campos são inválidos.',
    'err.offlineWrite': 'Você está offline. Não dá para salvar alterações agora.',
  },
});
