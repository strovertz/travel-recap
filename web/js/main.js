// App entry: config + auth, core views, optional features, then the router.
import { h, $, clear } from './core/dom.js';
import { t, addStrings, onLangChange } from './core/i18n.js';
import * as auth from './core/auth.js';
import { me as loadMe } from './core/store.js';
import { registerRoute, start, rerender, match } from './core/router.js';
import { spinner, errorBox } from './core/ui.js';
import { initShell, renderShell } from './views/shell.js';
import { renderLogin } from './views/login.js';
import { renderTrips } from './views/trips.js';
import { renderTrip } from './views/trip.js';
import { renderInvite } from './views/invite.js';
import { renderSettings } from './views/settings.js';
import './views/overview.js';
import './views/legs.js';
import './views/tickets.js';
import './views/stays.js';
import './views/members.js';
import './views/recap.js';

addStrings({
  en: { 'nf.title': 'Page not found', 'nf.lead': 'That address doesn’t exist here.', 'nf.home': 'Go to your trips', 'boot.fail': 'The app couldn’t start.' },
  pt: { 'nf.title': 'Página não encontrada', 'nf.lead': 'Esse endereço não existe aqui.', 'nf.home': 'Ir para suas viagens', 'boot.fail': 'O app não conseguiu iniciar.' },
});

registerRoute('#/', (c, ctx) => renderTrips(c, ctx), { core: true });
registerRoute('#/trips/:id', (c, ctx) => renderTrip(c, ctx), { core: true });
registerRoute('#/trips/:id/:tab', (c, ctx) => renderTrip(c, ctx), { core: true });
registerRoute('#/invite/:token', (c, ctx) => renderInvite(c, ctx), { core: true });
registerRoute('#/settings', (c, ctx) => renderSettings(c, ctx), { core: true });

let cleanup = null;
let prevPath = null;
let seq = 0;

function notFound(container) {
  container.append(h('div', { class: 'page-head' }, h('h1', {}, t('nf.title'))),
    h('p', {}, t('nf.lead')), h('a', { class: 'btn pri', href: '#/' }, t('nf.home')));
}

async function onRoute({ route, params, query, path }) {
  const my = ++seq;
  const main = $('#main');
  if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  renderShell();
  const page = h('div', { class: 'page' });
  const swap = () => { clear(main).append(page); };

  if (!auth.isLoggedIn()) {
    const returnHash = location.hash && location.hash !== '#/' ? location.hash : null;
    if (returnHash) auth.rememberReturn(returnHash);
    document.title = 'travel';
    renderLogin(page, { returnHash: returnHash || '#/', invite: path.startsWith('invite/') });
    swap();
    prevPath = path;
    return;
  }
  const back = auth.takeReturn();
  if (back && back !== location.hash) { location.replace(back); return; }

  let me;
  try { me = await loadMe(); }
  catch (e) {
    if (my !== seq) return;
    if (!auth.isLoggedIn()) return; // 401 → logged out → re-routed
    page.append(errorBox(e, () => rerender()));
    swap();
    return;
  }
  if (my !== seq) return;

  const ctx = {
    params, query, path, me, prevPath,
    refresh: async () => { await loadMe({ refresh: true }).catch(() => {}); rerender(); },
  };
  document.title = 'travel';
  let result;
  try {
    if (route) result = route.render(page, ctx); else notFound(page);
  } catch (e) {
    console.error(e);
    page.append(errorBox(e));
  }
  swap();
  if (typeof result === 'function') cleanup = result;
  else if (result && typeof result.then === 'function') result.then((r) => { if (typeof r === 'function' && my === seq) cleanup = r; }).catch((e) => { console.error(e); page.append(errorBox(e)); });
  if (!(result && result.focusHandled)) {
    if (prevPath !== null && prevPath !== path) { main.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  prevPath = path;
}

async function boot() {
  const main = $('#main');
  main.append(spinner());
  initShell();
  try {
    await auth.init();
  } catch (e) {
    console.error(e);
    clear(main).append(h('div', { class: 'page' }, h('h1', {}, t('boot.fail')), errorBox(e, () => location.reload())));
    return;
  }
  try {
    await import('./features/index.js');
  } catch (e) {
    console.warn('features not loaded:', e);
  }
  auth.onAuthChange(() => rerender());
  onLangChange(() => rerender());
  start(onRoute);
}

boot();

export { match };
