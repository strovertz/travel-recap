// #/trips/:id[/:tab] — trip header + tab bar; each tab renders into the panel with ctx.
import { h, clear, icon } from '../core/dom.js';
import { t, addStrings } from '../core/i18n.js';
import { api } from '../core/api.js';
import { getTrip, invalidate } from '../core/store.js';
import { openForm, confirmDialog, toastError, toast, spinner, errorBox } from '../core/ui.js';
import { tripTabs, tabLabel, navigate } from '../core/router.js';
import { statusBadge, roleBadge, avatarStack, dateRange, tripFields, cleanTrip, validateTrip } from './common.js';

addStrings({
  en: {
    'trip.back': 'All trips', 'trip.edit': 'Edit trip', 'trip.delete': 'Delete trip', 'trip.tabs': 'Trip sections',
    'trip.deleteConfirm': 'Delete “{name}” and everything in it (legs, tickets, stays, files) for all members? This can’t be undone.',
    'trip.deleted': 'Trip deleted', 'trip.updated': 'Trip updated', 'trip.tabError': 'This section failed to load.',
  },
  pt: {
    'trip.back': 'Todas as viagens', 'trip.edit': 'Editar viagem', 'trip.delete': 'Apagar viagem', 'trip.tabs': 'Seções da viagem',
    'trip.deleteConfirm': 'Apagar “{name}” e tudo dentro dela (trechos, passagens, hospedagens, arquivos) para todos os membros? Não dá para desfazer.',
    'trip.deleted': 'Viagem apagada', 'trip.updated': 'Viagem atualizada', 'trip.tabError': 'Esta seção não carregou.',
  },
});

let lastTripId = null;

export function roleOf(bundle, me) {
  return bundle?.trip?.role || bundle?.members?.find((m) => m.sub === me?.sub)?.role || 'viewer';
}

async function editTrip(bundle, refresh) {
  const trip = bundle.trip;
  const v = await openForm({
    title: t('trip.edit'), fields: tripFields(null, trip), values: trip, validate: validateTrip,
    deleteLabel: t('trip.delete'),
    onDelete: async () => {
      if (!(await confirmDialog(t('trip.deleteConfirm', { name: trip.name }), { okLabel: t('trip.delete') }))) return false;
      try {
        await api('DELETE', `/trips/${encodeURIComponent(trip.id)}`);
        toast(t('trip.deleted'), 'ok');
        navigate('#/');
        return true;
      } catch (e) { toastError(e); return false; }
    },
  });
  if (!v) return;
  try {
    const { name, origin, startDate, endDate, currency, status } = cleanTrip(v);
    await api('PUT', `/trips/${encodeURIComponent(trip.id)}`, { name, origin, startDate, endDate, currency, status, cover: trip.cover ?? null });
    toast(t('trip.updated'), 'ok');
    await refresh();
  } catch (e) { toastError(e); }
}

export function renderTrip(container, { params, me, prevPath }) {
  const id = params.id;
  const tabs = tripTabs();
  const tabId = params.tab || tabs[0]?.id;
  const tab = tabs.find((x) => x.id === tabId);
  if (!tab) { navigate(`#/trips/${encodeURIComponent(id)}`); return; }
  const sameTrip = lastTripId === id && prevPath?.startsWith(`trips/${id}`);
  lastTripId = id;

  const header = h('div', { class: 'trip-head' });
  const nav = h('nav', { class: 'tabbar', 'aria-label': t('trip.tabs') });
  const panel = h('section', { class: 'tab-panel', id: 'tab-panel', 'aria-label': tabLabel(tab) });
  container.append(header, nav, panel);
  panel.append(spinner());

  let bundle = null;

  const refresh = async () => {
    invalidate(id);
    try { bundle = await getTrip(id, { refresh: true }); }
    catch (e) { toastError(e); return bundle; }
    if (container.isConnected) paint(false);
    return bundle;
  };

  const paint = (focusTab) => {
    const trip = bundle.trip;
    const role = roleOf(bundle, me);
    const canEdit = role === 'editor' || role === 'owner';
    document.title = `${trip.name} · travel`;
    clear(header).append(
      h('a', { class: 'backlink', href: '#/' }, icon('back', 18), t('trip.back')),
      h('div', { class: 'th-row' },
        h('div', { class: 'th-main' },
          h('h1', {}, trip.name),
          h('p', { class: 'th-meta' },
            h('span', {}, dateRange(trip.startDate, trip.endDate)),
            trip.origin ? h('span', { class: 'origin' }, icon('flight', 16), trip.origin) : null,
            statusBadge(trip.status), roleBadge(role))),
        h('div', { class: 'th-side' },
          avatarStack(bundle.members || []),
          role === 'owner' ? h('button', { type: 'button', class: 'btn', onclick: () => editTrip(bundle, refresh) }, icon('edit', 18), t('trip.edit')) : null)));
    clear(nav).append(h('ul', {}, tabs.map((x) => h('li', {},
      h('a', { href: `#/trips/${encodeURIComponent(id)}/${x.id}`, 'aria-current': x.id === tab.id ? 'page' : null, dataset: { tab: x.id } }, tabLabel(x))))));
    const active = nav.querySelector('[aria-current="page"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (focusTab) active?.focus({ preventScroll: true });
    clear(panel);
    const ctx = { trip, bundle, me, role, canEdit, refresh };
    try {
      const r = tab.render(panel, ctx);
      if (r && typeof r.catch === 'function') r.catch((e) => { console.error(e); panel.append(errorBox(e)); });
    } catch (e) {
      console.error(e);
      panel.append(h('p', { class: 'errbox', role: 'alert' }, t('trip.tabError')));
    }
  };

  (async () => {
    try { bundle = await getTrip(id, { refresh: !sameTrip }); }
    catch (e) {
      clear(panel).append(errorBox(e, () => navigate(location.hash)));
      return;
    }
    if (container.isConnected) paint(sameTrip);
  })();

  return { focusHandled: sameTrip };
}
