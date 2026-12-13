// Trip tab: recap (order 90) — builds the route string and opens the public recap map.
import { h, icon } from '../core/dom.js';
import { t, tn, addStrings } from '../core/i18n.js';
import { registerTripTab } from '../core/router.js';
import { emptyState } from '../core/ui.js';
import { sectionHead, recapRoute, recapUrl, sortLegs, MODES } from './common.js';

addStrings({
  en: {
    'rc.title': 'Recap', 'rc.lead': 'See this trip on the recap map: routes drawn as arcs, kilometres, countries and flight hours.',
    'rc.open': 'Open recap map', 'rc.route': 'Route', 'rc.empty': 'Add legs to build the recap route.', 'rc.places': 'Places',
    'rc.newTab': '(opens in a new tab)', 'rc.note': 'The map opens as a draft — nothing is saved there unless you save it.',
    'rc.byMode': 'By mode',
  },
  pt: {
    'rc.title': 'Recap', 'rc.lead': 'Veja esta viagem no mapa do recap: rotas em arco, quilômetros, países e horas de voo.',
    'rc.open': 'Abrir mapa do recap', 'rc.route': 'Rota', 'rc.empty': 'Adicione trechos para montar a rota do recap.', 'rc.places': 'Lugares',
    'rc.newTab': '(abre em nova aba)', 'rc.note': 'O mapa abre como rascunho — nada é salvo lá a menos que você salve.',
    'rc.byMode': 'Por meio',
  },
});

function render(el, ctx) {
  const legs = sortLegs(ctx.bundle.legs || []);
  el.append(sectionHead(t('rc.title')));
  if (!legs.length) { el.append(emptyState(t('rc.empty'))); return; }
  const route = recapRoute(legs);
  const places = new Set(legs.flatMap((l) => [l.from, l.to]).filter(Boolean).map((x) => String(x).toUpperCase()));
  const modes = MODES.map((m) => [m, legs.filter((l) => l.mode === m).length]).filter(([, n]) => n);
  el.append(
    h('p', { class: 'lead' }, t('rc.lead')),
    h('div', { class: 'card recap-card' },
      h('h3', {}, t('rc.route')),
      h('pre', { class: 'route' }, route),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', {}, String(legs.length)), h('span', {}, tn('legs.count', legs.length).replace(/^\d+\s*/, ''))),
        h('div', { class: 'stat' }, h('b', {}, String(places.size)), h('span', {}, t('rc.places'))),
        modes.map(([m, n]) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, t(`mode.${m}`))))),
      h('a', { class: 'btn pri lg', href: recapUrl(ctx.trip, legs), target: '_blank', rel: 'noopener' },
        icon('globe', 18), t('rc.open'), h('span', { class: 'sr-only' }, ` ${t('rc.newTab')}`), icon('ext', 16)),
      h('p', { class: 'mut small' }, t('rc.note'))));
}

registerTripTab({ id: 'recap', label: { en: 'Recap', pt: 'Recap' }, order: 90, render });
