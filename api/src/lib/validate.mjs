// Small schema validator. Unknown fields are dropped; failures throw HttpError 400.
import { badRequest } from './errors.mjs';

export const LIMITS = {
  short: 120, notes: 1000, checklistItems: 50, membersPerTrip: 20, legsPerTrip: 200,
  itemsPerTrip: 500, // generic cap for stays/activities/expenses/checklists/documents (not in contract)
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TZ_RE = /^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
export const SUB_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const ID_PATTERN = /^[a-z2-7]{12}$/;

export function isDate(v) {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export function isDateTime(v) {
  if (typeof v !== 'string' || !DATETIME_RE.test(v)) return false;
  const [h, m] = v.slice(11).split(':').map(Number);
  return isDate(v.slice(0, 10)) && h < 24 && m < 60;
}

/* Schema builders. Common options: required, nullable, default. */
export const t = {
  str: (o = {}) => ({ kind: 'str', max: LIMITS.short, ...o }),
  text: (o = {}) => ({ kind: 'str', max: LIMITS.notes, multiline: true, ...o }),
  enum: (values, o = {}) => ({ kind: 'enum', values, ...o }),
  date: (o = {}) => ({ kind: 'date', ...o }),
  datetime: (o = {}) => ({ kind: 'datetime', ...o }),
  num: (o = {}) => ({ kind: 'num', ...o }),
  int: (o = {}) => ({ kind: 'num', int: true, ...o }),
  money: (o = {}) => ({ kind: 'num', money: true, min: 0, max: 1e9, ...o }),
  bool: (o = {}) => ({ kind: 'bool', ...o }),
  arr: (items, o = {}) => ({ kind: 'arr', items, ...o }),
  obj: (fields, o = {}) => ({ kind: 'obj', fields, ...o }),
  email: (o = {}) => ({ kind: 'str', max: 254, pattern: EMAIL_RE, patternMsg: 'must be an email', ...o }),
  currency: (o = {}) => ({ kind: 'str', max: 3, pattern: /^[A-Z]{3}$/, upper: true, patternMsg: 'must be an ISO 4217 code', ...o }),
  iata: (o = {}) => ({ kind: 'str', max: 3, pattern: /^([A-Z]{3})?$/, upper: true, patternMsg: 'must be a 3-letter IATA code', ...o }),
  tz: (o = {}) => ({ kind: 'str', max: 64, pattern: TZ_RE, patternMsg: 'must be an IANA time zone', ...o }),
  sub: (o = {}) => ({ kind: 'str', max: 64, pattern: SUB_RE, patternMsg: 'must be a user id', ...o }),
  id: (o = {}) => ({ kind: 'str', max: 12, pattern: ID_PATTERN, patternMsg: 'must be an id', ...o }),
};

function fail(path, msg) { throw badRequest(`${path || 'body'} ${msg}`); }

function check(spec, v, path) {
  if (v === undefined || v === null || (spec.kind !== 'str' && v === '')) {
    if (spec.required && !(v === null && spec.nullable)) fail(path, 'is required');
    if (v === null && spec.nullable) return null;
    if (v === undefined || v === '' || v === null) {
      if (spec.default !== undefined) return typeof spec.default === 'function' ? spec.default() : structuredClone(spec.default);
      return spec.kind === 'bool' ? false : null;
    }
  }
  switch (spec.kind) {
    case 'str': {
      if (typeof v !== 'string') fail(path, 'must be a string');
      let s = v.trim();
      if (spec.upper) s = s.toUpperCase();
      if (spec.required && !s) fail(path, 'is required');
      if (!s && spec.nullable) return null;
      if (s.length > spec.max) fail(path, `must have at most ${spec.max} characters`);
      if (CTRL_RE.test(s) || (!spec.multiline && /[\r\n]/.test(s))) fail(path, 'has invalid characters');
      if (s && spec.pattern && !spec.pattern.test(s)) fail(path, spec.patternMsg || 'is invalid');
      return s;
    }
    case 'enum':
      if (!spec.values.includes(v)) fail(path, `must be one of ${spec.values.join(', ')}`);
      return v;
    case 'date':
      if (!isDate(v)) fail(path, 'must be a date (YYYY-MM-DD)');
      return v;
    case 'datetime':
      if (!isDateTime(v)) fail(path, 'must be a local date-time (YYYY-MM-DDTHH:mm)');
      return v;
    case 'num': {
      if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a number');
      if (spec.int && !Number.isInteger(v)) fail(path, 'must be an integer');
      if (spec.money && Math.abs(Math.round(v * 100) - v * 100) > 1e-6) fail(path, 'must have at most 2 decimals');
      if (spec.min !== undefined && v < spec.min) fail(path, `must be >= ${spec.min}`);
      if (spec.max !== undefined && v > spec.max) fail(path, `must be <= ${spec.max}`);
      return spec.money ? Math.round(v * 100) / 100 : v;
    }
    case 'bool':
      if (typeof v !== 'boolean') fail(path, 'must be a boolean');
      return v;
    case 'arr': {
      if (!Array.isArray(v)) fail(path, 'must be an array');
      if (spec.max !== undefined && v.length > spec.max) fail(path, `must have at most ${spec.max} items`);
      return v.map((x, i) => check(spec.items, x, `${path}[${i}]`));
    }
    case 'obj': {
      if (typeof v !== 'object' || Array.isArray(v)) fail(path, 'must be an object');
      return validateFields(spec.fields, v, path);
    }
    default:
      throw new Error(`unknown schema kind ${spec.kind}`);
  }
}

function validateFields(fields, input, prefix) {
  const out = {};
  for (const [name, spec] of Object.entries(fields)) {
    out[name] = check(spec, input[name], prefix ? `${prefix}.${name}` : name);
  }
  return out;
}

/**
 * Validates `input` against an object of field specs.
 * With { partial: true } only fields present in input are validated/returned.
 */
export function validate(fields, input, { partial = false } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw badRequest('body must be a JSON object');
  if (!partial) return validateFields(fields, input, '');
  const sub = {};
  for (const k of Object.keys(fields)) if (Object.hasOwn(input, k)) sub[k] = fields[k];
  return validateFields(sub, input, '');
}
