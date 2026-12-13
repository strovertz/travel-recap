// Trip tab: legs (order 20) — grouped by departure date.
import { h, icon } from '../core/dom.js';
import { t, tn, addStrings, fmtDate, fmtTime } from '../core/i18n.js';
import { api } from '../core/api.js';
import { registerTripTab } from '../core/router.js';
import { openForm, confirmDialog, emptyState, toastError, toast } from '../core/ui.js';
import { MODES, sortLegs, modeIcon, legDuration, fmtDuration, timeZones, normPlace, sectionHead, daysBetween } from './common.js';

addStrings({
  en: {
    'legs.title': 'Legs', 'legs.add': 'Add leg', 'legs.edit': 'Edit leg', 'legs.empty': 'No legs yet. Add flights, trains, buses or drives.',
    'legs.mode': 'Mode', 'legs.from': 'From', 'legs.to': 'To', 'legs.placeHint': 'IATA code (GRU) or city name',
    'legs.departAt': 'Departure (local time)', 'legs.arriveAt': 'Arrival (local time)', 'legs.fromTz': 'Departure time zone', 'legs.toTz': 'Arrival time zone',
    'legs.tzHint': 'Optional, e.g. America/Sao_Paulo — gives exact durations', 'legs.carrier': 'Carrier', 'legs.number': 'Number',
    'legs.pnr': 'Booking code (PNR)', 'legs.deleteConfirm': 'Delete leg {from} → {to}? Tickets for this leg will be deleted too.',
    'legs.arriveBefore': 'Arrival can’t be before departure.', 'legs.saved': 'Leg saved', 'legs.count.one': '{n} leg', 'legs.count.other': '{n} legs',
    'legs.nextDay': '+{n}d', 'legs.actions': 'Actions for {from} → {to}',
  },
  pt: {
    'legs.title': 'Trechos', 'legs.add': 'Adicionar trecho', 'legs.edit': 'Editar trecho', 'legs.empty': 'Nenhum trecho ainda. Adicione voos, trens, ônibus ou viagens de carro.',
    'legs.mode': 'Meio', 'legs.from': 'De', 'legs.to': 'Para', 'legs.placeHint': 'Código IATA (GRU) ou nome da cidade',
    'legs.departAt': 'Partida (hora local)', 'legs.arriveAt': 'Chegada (hora local)', 'legs.fromTz': 'Fuso da partida', 'legs.toTz': 'Fuso da chegada',
    'legs.tzHint': 'Opcional, ex.: America/Sao_Paulo — dá a duração exata', 'legs.carrier': 'Companhia', 'legs.number': 'Número',
    'legs.pnr': 'Código da reserva (PNR)', 'legs.deleteConfirm': 'Apagar o trecho {from} → {to}? As passagens dele também serão apagadas.',
    'legs.arriveBefore': 'A chegada não pode ser antes da partida.', 'legs.saved': 'Trecho salvo', 'legs.count.one': '{n} trecho', 'legs.count.other': '{n} trechos',
    'legs.nextDay': '+{n}d', 'legs.actions': 'Ações para {from} → {to}',
  },
});

function fields(trip) {
  const tzs = timeZones();
  const day = trip.startDate ? `${trip.startDate}T00:00` : undefined;
  return [
    { name: 'mode', label: t('legs.mode'), type: 'select', required: true, options: MODES.map((m) => ({ value: m, label: t(`mode.${m}`) })) },
    { name: 'carrier', label: t('legs.carrier'), type: 'text', maxlength: 120 },
    { name: 'from', label: t('legs.from'), type: 'text', required: true, maxlength: 120, hint: t('legs.placeHint') },
    { name: 'to', label: t('legs.to'), type: 'text', required: true, maxlength: 120, hint: t('legs.placeHint') },
    { name: 'departAt', label: t('legs.departAt'), type: 'datetime-local', required: true, min: undefined, placeholder: day },
    { name: 'arriveAt', label: t('legs.arriveAt'), type: 'datetime-local' },
    { name: 'fromTz', label: t('legs.fromTz'), type: 'text', maxlength: 64, suggestions: tzs, hint: t('legs.tzHint') },
    { name: 'toTz', label: t('legs.toTz'), type: 'text', maxlength: 64, suggestions: tzs },
    { name: 'number', label: t('legs.number'), type: 'text', maxlength: 120 },
    { name: 'pnr', label: t('legs.pnr'), type: 'text', maxlength: 120 },
    { name: 'notes', label: t('common.notes'), type: 'textarea', maxlength: 1000, wide: true },
  ];
}

function validate(v) {
  if (v.arriveAt && v.departAt && !v.fromTz && !v.toTz && v.arriveAt < v.departAt) return t('legs.arriveBefore');
  return null;
}

function clean(v) {
  return { ...v, from: normPlace(v.from), to: normPlace(v.to), arriveAt: v.arriveAt || null, fromTz: v.fromTz || null, toTz: v.toTz || null };
}

export async function editLeg(ctx, leg) {
  const base = `/trips/${encodeURIComponent(ctx.trip.id)}/legs`;
  const v = await openForm({
    title: leg ? t('legs.edit') : t('legs.add'),
    fields: fields(ctx.trip),
    values: leg || { mode: 'flight', departAt: ctx.trip.startDate ? `${ctx.trip.startDate}T09:00` : '' },
    validate,
    onDelete: leg ? () => deleteLeg(ctx, leg) : null,
  });
  if (!v) return;
  try {
    if (leg) await api('PUT', `${base}/${encodeURIComponent(leg.id)}`, clean(v));
    else await api('POST', base, clean(v));
    toast(t('legs.saved'), 'ok');
    await ctx.refresh();
  } catch (e) { toastError(e); }
}

async function deleteLeg(ctx, leg) {
  if (!(await confirmDialog(t('legs.deleteConfirm', { from: leg.from, to: leg.to })))) return false;
  try {
    await api('DELETE', `/trips/${encodeURIComponent(ctx.trip.id)}/legs/${encodeURIComponent(leg.id)}`);
    toast(t('common.deleted'), 'ok');
    await ctx.refresh();
    return true;
  } catch (e) { toastError(e); return false; }
}

const tzCity = (tz) => String(tz).split('/').pop().replace(/_/g, ' ');

function legItem(ctx, leg) {
  const d = legDuration(leg);
  const plus = leg.arriveAt && leg.departAt ? daysBetween(leg.departAt.slice(0, 10), leg.arriveAt.slice(0, 10)) : 0;
  const meta = [leg.carrier && `${leg.carrier} ${leg.number || ''}`.trim(), !leg.carrier && leg.number, leg.pnr && `PNR ${leg.pnr}`].filter(Boolean);
  return h('li', { class: 'card leg' },
    h('div', { class: 'leg-ic', title: t(`mode.${leg.mode}`) }, modeIcon(leg.mode), h('span', { class: 'sr-only' }, t(`mode.${leg.mode}`))),
    h('div', { class: 'leg-body' },
      h('div', { class: 'leg-times' },
        h('div', { class: 'pt' }, h('b', {}, leg.from), h('time', { datetime: leg.departAt }, fmtTime(leg.departAt)), leg.fromTz ? h('small', { title: leg.fromTz }, tzCity(leg.fromTz)) : null),
        h('div', { class: 'leg-mid', 'aria-hidden': 'true' }, h('span', { class: 'line' }), d ? h('small', {}, fmtDuration(d.minutes)) : null),
        h('div', { class: 'pt end' }, h('b', {}, leg.to),
          leg.arriveAt ? h('time', { datetime: leg.arriveAt }, fmtTime(leg.arriveAt), plus > 0 ? h('sup', {}, t('legs.nextDay', { n: plus })) : null) : h('span', { class: 'mut' }, '—'),
          leg.toTz ? h('small', { title: leg.toTz }, tzCity(leg.toTz)) : null)),
      d ? h('p', { class: 'sr-only' }, fmtDuration(d.minutes)) : null,
      meta.length ? h('p', { class: 'leg-meta mut small' }, meta.join(' · ')) : null,
      leg.notes ? h('p', { class: 'leg-notes small' }, leg.notes) : null),
    ctx.canEdit ? h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('common.edit')}: ${leg.from} → ${leg.to}`, onclick: () => editLeg(ctx, leg) }, icon('edit', 18))) : null);
}

function render(el, ctx) {
  const legs = sortLegs(ctx.bundle.legs || []);
  el.append(sectionHead(t('legs.title'),
    legs.length ? h('span', { class: 'mut small' }, tn('legs.count', legs.length)) : null,
    ctx.canEdit ? h('button', { type: 'button', class: 'btn pri', onclick: () => editLeg(ctx) }, icon('plus', 18), t('legs.add')) : null));
  if (!legs.length) {
    el.append(emptyState(t('legs.empty'), ctx.canEdit ? t('legs.add') : null, ctx.canEdit ? () => editLeg(ctx) : null));
    return;
  }
  const groups = new Map();
  for (const l of legs) {
    const day = (l.departAt || '').slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(l);
  }
  for (const [day, list] of groups) {
    el.append(h('section', { class: 'day-group' },
      h('h3', { class: 'day-h' }, h('time', { datetime: day }, fmtDate(day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))),
      h('ul', { class: 'leg-list' }, list.map((l) => legItem(ctx, l)))));
  }
}

registerTripTab({ id: 'legs', label: { en: 'Legs', pt: 'Trechos' }, order: 20, render });
