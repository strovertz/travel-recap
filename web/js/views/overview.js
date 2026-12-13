// Trip tab: overview (order 10).
import { h, icon } from '../core/dom.js';
import { t, tn, addStrings, fmtDate } from '../core/i18n.js';
import { registerTripTab, tripTabs, tabLabel } from '../core/router.js';
import { todayIso, nowLocalIso, daysBetween, sortLegs, modeIcon, legDuration, fmtDuration, dateRange } from './common.js';

addStrings({
  en: {
    'tab.overview': 'Overview', 'ov.startsIn.one': 'Starts in {n} day', 'ov.startsIn.other': 'Starts in {n} days', 'ov.startsToday': 'Starts today',
    'ov.dayOf': 'Day {d} of {n}', 'ov.ended': 'Trip ended', 'ov.legs': 'Legs', 'ov.stays': 'Stays', 'ov.members': 'People', 'ov.nights': 'Nights booked',
    'ov.nextLeg': 'Next leg', 'ov.noNext': 'No upcoming legs.', 'ov.links': 'Go to', 'ov.dates': 'Dates', 'ov.length': 'Length',
    'ov.myTickets': 'Your tickets', 'ov.ticketsOf': '{a} of {b} legs',
  },
  pt: {
    'tab.overview': 'Resumo', 'ov.startsIn.one': 'Começa em {n} dia', 'ov.startsIn.other': 'Começa em {n} dias', 'ov.startsToday': 'Começa hoje',
    'ov.dayOf': 'Dia {d} de {n}', 'ov.ended': 'Viagem encerrada', 'ov.legs': 'Trechos', 'ov.stays': 'Hospedagens', 'ov.members': 'Pessoas', 'ov.nights': 'Noites reservadas',
    'ov.nextLeg': 'Próximo trecho', 'ov.noNext': 'Nenhum trecho pela frente.', 'ov.links': 'Ir para', 'ov.dates': 'Datas', 'ov.length': 'Duração',
    'ov.myTickets': 'Suas passagens', 'ov.ticketsOf': '{a} de {b} trechos',
  },
});

function countdown(trip) {
  const today = todayIso();
  if (!trip.startDate) return '';
  if (trip.startDate > today) return tn('ov.startsIn', daysBetween(today, trip.startDate));
  if (trip.startDate === today) return t('ov.startsToday');
  if (!trip.endDate || trip.endDate >= today) {
    return t('ov.dayOf', { d: daysBetween(trip.startDate, today) + 1, n: daysBetween(trip.startDate, trip.endDate || trip.startDate) + 1 });
  }
  return t('ov.ended');
}

function stat(label, value) { return h('div', { class: 'stat' }, h('b', {}, String(value)), h('span', {}, label)); }

function render(el, { trip, bundle, me }) {
  const legs = sortLegs(bundle.legs || []);
  const stays = bundle.stays || [];
  const now = nowLocalIso();
  const next = legs.find((l) => (l.departAt || '') >= now);
  const nights = stays.reduce((s, x) => s + Math.max(0, daysBetween(x.checkIn, x.checkOut) || 0), 0);
  const mine = (bundle.tickets || []).filter((x) => x.sub === me?.sub).length;
  const len = trip.startDate && trip.endDate ? daysBetween(trip.startDate, trip.endDate) + 1 : null;

  el.append(
    h('div', { class: 'ov-band' },
      h('p', { class: 'ov-count' }, countdown(trip)),
      h('p', { class: 'ov-dates' }, dateRange(trip.startDate, trip.endDate), len ? ` · ${tn('days', len)}` : '')),
    h('div', { class: 'stats' },
      stat(t('ov.legs'), legs.length), stat(t('ov.stays'), stays.length), stat(t('ov.nights'), nights),
      stat(t('ov.members'), (bundle.members || []).length),
      stat(t('ov.myTickets'), `${mine}/${legs.length}`)),
    h('section', { class: 'card ov-next', 'aria-labelledby': 'ov-next-h' },
      h('h2', { id: 'ov-next-h' }, t('ov.nextLeg')),
      next ? h('a', { class: 'leg-line', href: `#/trips/${encodeURIComponent(trip.id)}/legs` },
        h('span', { class: 'leg-ic' }, modeIcon(next.mode)),
        h('span', { class: 'leg-route' }, h('b', {}, next.from), h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'), h('b', {}, next.to)),
        h('span', { class: 'mut small' }, [fmtDate(next.departAt), next.carrier ? `${next.carrier} ${next.number || ''}`.trim() : null,
          fmtDuration(legDuration(next)?.minutes)].filter(Boolean).join(' · ')))
        : h('p', { class: 'mut' }, t('ov.noNext'))),
    h('nav', { class: 'quick', 'aria-label': t('ov.links') },
      tripTabs().filter((x) => x.id !== 'overview').map((x) =>
        h('a', { class: 'chip', href: `#/trips/${encodeURIComponent(trip.id)}/${x.id}` }, tabLabel(x)))));
}

registerTripTab({ id: 'overview', label: { en: 'Overview', pt: 'Resumo' }, order: 10, render });
