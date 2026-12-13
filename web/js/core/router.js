// Hash router + registries for trip tabs, settings sections and extra routes.
import { pick } from './i18n.js';

const tabs = [];
const sections = [];
const routes = []; // { pattern, re, keys, render, core }

export function registerTripTab({ id, label, order = 100, render }) {
  const i = tabs.findIndex((x) => x.id === id);
  const tab = { id, label, order, render };
  if (i >= 0) tabs[i] = tab; else tabs.push(tab);
  tabs.sort((a, b) => a.order - b.order);
}

export function registerSettingsSection({ id, label, order = 100, render }) {
  const i = sections.findIndex((x) => x.id === id);
  const s = { id, label, order, render };
  if (i >= 0) sections[i] = s; else sections.push(s);
  sections.sort((a, b) => a.order - b.order);
}

function compile(pattern) {
  const keys = [];
  const p = String(pattern).replace(/^#?\/?/, '').replace(/\/$/, '');
  const src = p.split('/').filter(Boolean).map((seg) => {
    if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; }
    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { re: new RegExp(`^${src}/?$`), keys };
}

// render(container, ctx) with ctx = { params, query, me, refresh, path }.
// May return a cleanup function (called before the next route renders).
export function registerRoute(pattern, render, opts = {}) {
  const { re, keys } = compile(pattern);
  const r = { pattern, re, keys, render, core: !!opts.core, public: !!opts.public, nav: opts.nav };
  const i = routes.findIndex((x) => x.pattern === pattern);
  if (i >= 0) routes[i] = r;
  // Feature routes are checked before core ones so a specific pattern can't be shadowed.
  else if (r.core) routes.push(r); else routes.unshift(r);
}

export function tripTabs() { return tabs.slice(); }
export function settingsSections() { return sections.slice(); }
export function hasRoute(pattern) { return routes.some((r) => r.pattern === pattern); }
export function tabLabel(tab) { return pick(tab.label); }

export function parseHash(hash = location.hash) {
  const raw = (hash || '#/').replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart.replace(/\/$/, '');
  return { path, query: Object.fromEntries(new URLSearchParams(queryPart)) };
}

export function match(hash = location.hash) {
  const { path, query } = parseHash(hash);
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params, query, path };
    }
  }
  return { route: null, params: {}, query, path };
}

export function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? '' : '/'}${hash}`;
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

let handler = null;
export function start(onRoute) {
  handler = onRoute;
  window.addEventListener('hashchange', () => handler(match()));
  handler(match());
}
export function rerender() { if (handler) handler(match()); }
