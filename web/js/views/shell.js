// App chrome: top bar (brand, nav, theme + language toggles) and the offline banner.
import { h, $, clear, icon, brandMark } from '../core/dom.js';
import { t, addStrings, lang, setLang } from '../core/i18n.js';
import { hasRoute, parseHash } from '../core/router.js';
import { isLoggedIn } from '../core/auth.js';
import { isStale, onStale } from '../core/store.js';

addStrings({
  en: {
    'nav.trips': 'Trips', 'nav.documents': 'Documents', 'nav.settings': 'Settings', 'nav.main': 'Main',
    'nav.skip': 'Skip to content', 'theme.toLight': 'Switch to light theme', 'theme.toDark': 'Switch to dark theme',
    'lang.group': 'Language', 'offline.stale': 'Offline — showing saved copy.', 'offline.now': 'You’re offline.',
    'offline.savedAt': 'Saved {when}.',
  },
  pt: {
    'nav.trips': 'Viagens', 'nav.documents': 'Documentos', 'nav.settings': 'Ajustes', 'nav.main': 'Principal',
    'nav.skip': 'Pular para o conteúdo', 'theme.toLight': 'Mudar para tema claro', 'theme.toDark': 'Mudar para tema escuro',
    'lang.group': 'Idioma', 'offline.stale': 'Offline — mostrando cópia salva.', 'offline.now': 'Você está offline.',
    'offline.savedAt': 'Salvo {when}.',
  },
});

export function effectiveTheme() {
  const d = document.documentElement.dataset.theme;
  if (d === 'light' || d === 'dark') return d;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function setTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('travel.theme', theme);
  } else {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem('travel.theme');
  }
  const bar = $('#topbar');
  if (bar && 'ResizeObserver' in window) {
    new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${bar.offsetHeight}px`)).observe(bar);
  }
  syncThemeColor();
  renderShell();
  dispatchEvent(new CustomEvent('travel:theme'));
}

function syncThemeColor() {
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effectiveTheme() === 'dark' ? '#07130d' : '#ffffff');
}

export function renderShell() {
  const bar = $('#topbar');
  if (!bar) return;
  clear(bar);
  const { path } = parseHash();
  const section = path.startsWith('settings') ? 'settings' : path.startsWith('documents') ? 'documents' : 'trips';
  const dark = effectiveTheme() === 'dark';
  const navItems = isLoggedIn() ? [
    ['trips', '#/', t('nav.trips')],
    hasRoute('#/documents') ? ['documents', '#/documents', t('nav.documents')] : null,
    ['settings', '#/settings', t('nav.settings')],
  ].filter(Boolean) : [];

  bar.append(
    h('div', { class: 'topbar-in' },
      h('a', { class: 'brand', href: '#/', 'aria-label': 'travel' }, brandMark(28), h('b', {}, 'travel')),
      navItems.length ? h('nav', { class: 'mainnav', 'aria-label': t('nav.main') },
        navItems.map(([id, href, label]) => h('a', { href, 'aria-current': section === id ? 'page' : null }, label))) : h('span', { class: 'grow' }),
      h('div', { class: 'bar-tools' },
        h('div', { class: 'langsw', role: 'group', 'aria-label': t('lang.group') },
          ['en', 'pt'].map((l) => h('button', { type: 'button', 'aria-pressed': String(lang() === l), lang: l === 'pt' ? 'pt-BR' : 'en-US',
            onclick: () => setLang(l) }, l.toUpperCase()))),
        h('button', { type: 'button', class: 'icon-btn', id: 'themeBtn', 'aria-label': dark ? t('theme.toLight') : t('theme.toDark'),
          title: dark ? t('theme.toLight') : t('theme.toDark'), onclick: () => setTheme(dark ? 'light' : 'dark') }, icon(dark ? 'sun' : 'moon')))));
  const skip = $('#skip'); if (skip) skip.textContent = t('nav.skip');
  renderBanner();
}

export function renderBanner() {
  const el = $('#banner');
  if (!el) return;
  clear(el);
  const stale = isStale();
  const offline = !navigator.onLine;
  el.hidden = !stale && !offline;
  if (!el.hidden) el.append(h('p', {}, stale ? t('offline.stale') : t('offline.now')));
}

export function initShell() {
  onStale(renderBanner);
  addEventListener('online', renderBanner);
  addEventListener('offline', renderBanner);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { syncThemeColor(); renderShell(); });
  const skip = $('#skip');
  skip?.addEventListener('click', (e) => { e.preventDefault(); const m = $('#main'); m?.focus(); });
  const bar = $('#topbar');
  if (bar && 'ResizeObserver' in window) {
    new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${bar.offsetHeight}px`)).observe(bar);
  }
  syncThemeColor();
  renderShell();
}
