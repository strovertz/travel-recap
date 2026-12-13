// #/ — trips list, "coming up" (GET /me/upcoming) and create-trip form.
import { h, clear, icon } from '../core/dom.js';
import { t, tn, addStrings, fmtDate, fmtTime } from '../core/i18n.js';
import { api } from '../core/api.js';
import { listTrips, peekTrip, getTrip } from '../core/store.js';
import { openForm, emptyState, toastError, spinner, errorBox, toast } from '../core/ui.js';
import { navigate } from '../core/router.js';
import { statusBadge, roleBadge, avatarStack, dateRange, todayIso, daysBetween, tripFields, tripDefaults, cleanTrip, validateTrip, modeIcon } from './common.js';

addStrings({
  en: {
    'trips.title': 'Your trips', 'trips.new': 'New trip', 'trips.create': 'Create trip', 'trips.empty': 'No trips yet. Create one and invite your travel mates.',
    'trips.current': 'Now & upcoming', 'trips.past': 'Past', 'trips.upcoming': 'Coming up (30 days)', 'trips.created': 'Trip created',
    'trips.inDays.one': 'in {n} day', 'trips.inDays.other': 'in {n} days', 'trips.today': 'today', 'trips.ongoing': 'happening now',
    'up.leg': '{from} → {to}', 'up.stay': 'Check-in: {name}', 'up.seat': 'seat {seat}', 'trips.hello': 'Hi, {name}',
  },
  pt: {
    'trips.title': 'Suas viagens', 'trips.new': 'Nova viagem', 'trips.create': 'Criar viagem', 'trips.empty': 'Nenhuma viagem ainda. Crie uma e convide quem vai junto.',
    'trips.current': 'Agora e em breve', 'trips.past': 'Anteriores', 'trips.upcoming': 'Em breve (30 dias)', 'trips.created': 'Viagem criada',
    'trips.inDays.one': 'em {n} dia', 'trips.inDays.other': 'em {n} dias', 'trips.today': 'hoje', 'trips.ongoing': 'acontecendo agora',
    'up.leg': '{from} → {to}', 'up.stay': 'Check-in: {name}', 'up.seat': 'assento {seat}', 'trips.hello': 'Olá, {name}',
  },
});

export async function createTrip(me) {
  const v = await openForm({ title: t('trips.new'), fields: tripFields(me), values: tripDefaults(me), submitLabel: t('trips.create'), validate: validateTrip });
  if (!v) return;
  try {
    const trip = await api('POST', '/trips', cleanTrip(v));
    toast(t('trips.created'), 'ok');
    navigate(`#/trips/${trip.id}`);
  } catch (e) { toastError(e); }
}

function when(trip) {
  const today = todayIso();
  if (trip.startDate > today) return tn('trips.inDays', daysBetween(today, trip.startDate));
  if (trip.endDate >= today) return t('trips.ongoing');
  return null;
}

function tripCard(trip) {
  const b = peekTrip(trip.id);
  const w = when(trip);
  return h('li', {},
    h('a', { class: 'card trip-card', href: `#/trips/${encodeURIComponent(trip.id)}` },
      h('div', { class: 'tc-top' }, statusBadge(trip.status), roleBadge(trip.role), w ? h('span', { class: 'when' }, w) : null),
      h('h3', {}, trip.cover && [...trip.cover].length <= 4 ? h('span', { class: 'cover', 'aria-hidden': 'true' }, trip.cover) : null, trip.name),
      h('p', { class: 'mut' }, dateRange(trip.startDate, trip.endDate)),
      h('div', { class: 'tc-foot' },
        trip.origin ? h('span', { class: 'origin' }, icon('flight', 16), trip.origin) : h('span'),
        b?.members ? avatarStack(b.members) : null)));
}

function upcomingList(up) {
  const items = [];
  for (const x of up?.tickets || []) {
    items.push({ at: x.leg?.departAt || '', href: `#/trips/${x.trip?.id}/legs`, icon: modeIcon(x.leg?.mode),
      title: t('up.leg', { from: x.leg?.from, to: x.leg?.to }),
      sub: [x.trip?.name, x.leg?.carrier && `${x.leg.carrier} ${x.leg.number || ''}`.trim(), x.ticket?.seat && t('up.seat', { seat: x.ticket.seat })].filter(Boolean).join(' · ') });
  }
  for (const x of up?.stays || []) {
    items.push({ at: x.stay?.checkIn || '', href: `#/trips/${x.trip?.id}/stays`, icon: icon('bed', 18),
      title: t('up.stay', { name: x.stay?.name || '' }), sub: x.trip?.name || '' });
  }
  items.sort((a, b) => a.at.localeCompare(b.at));
  if (!items.length) return null;
  return h('section', { class: 'upcoming', 'aria-labelledby': 'up-h' },
    h('h2', { id: 'up-h' }, t('trips.upcoming')),
    h('ol', { class: 'up-list' }, items.slice(0, 8).map((it) => h('li', {},
      h('a', { href: it.href },
        h('span', { class: 'up-ic' }, it.icon),
        h('span', { class: 'up-txt' }, h('b', {}, it.title), h('small', {}, it.sub)),
        h('time', { datetime: it.at }, fmtDate(it.at, { weekday: 'short', day: 'numeric', month: 'short' }), it.at.length > 10 ? h('small', {}, fmtTime(it.at)) : null))))));
}

export function renderTrips(container, { me }) {
  const head = h('div', { class: 'page-head' },
    h('div', {}, h('p', { class: 'eyebrow' }, t('trips.hello', { name: me?.name || '' })), h('h1', {}, t('trips.title'))),
    h('button', { type: 'button', class: 'btn pri', onclick: () => createTrip(me) }, icon('plus', 18), t('trips.new')));
  const upBox = h('div');
  const body = h('div', {}, spinner());
  container.append(head, upBox, body);

  api('GET', '/me/upcoming').then((up) => { const n = upcomingList(up); if (n) upBox.append(n); }).catch(() => { /* optional */ });

  const load = async (refresh) => {
    let trips;
    try { trips = await listTrips({ refresh }); }
    catch (e) { clear(body).append(errorBox(e, () => load(true))); return; }
    clear(body);
    if (!trips.length) { body.append(emptyState(t('trips.empty'), t('trips.new'), () => createTrip(me))); return; }
    const today = todayIso();
    const current = trips.filter((x) => (x.endDate || x.startDate || '') >= today && x.status !== 'done')
      .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
    const past = trips.filter((x) => !current.includes(x));
    if (current.length) body.append(h('section', { 'aria-labelledby': 'tr-cur' }, h('h2', { id: 'tr-cur' }, t('trips.current')), h('ul', { class: 'trip-grid' }, current.map(tripCard))));
    if (past.length) body.append(h('section', { 'aria-labelledby': 'tr-past' }, h('h2', { id: 'tr-past' }, t('trips.past')), h('ul', { class: 'trip-grid' }, past.map(tripCard))));
    // Warm bundles (for member avatars + offline copies) for trips not cached yet.
    if (!trips.stale) {
      const missing = trips.filter((x) => !peekTrip(x.id)).slice(0, 8);
      if (missing.length) {
        await Promise.allSettled(missing.map((x) => getTrip(x.id)));
        if (container.isConnected) {
          for (const x of missing) {
            const b = peekTrip(x.id);
            const card = body.querySelector(`a[href="#/trips/${CSS.escape(encodeURIComponent(x.id))}"] .tc-foot`);
            if (b?.members && card && !card.querySelector('.avatars')) card.append(avatarStack(b.members));
          }
        }
      }
    }
  };
  load(true);
}
