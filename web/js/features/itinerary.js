// Itinerary tab: day-by-day timeline merging legs, stays and activities.
import { h, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { t, addStrings, fmtDate } from '../core/i18n.js';
import { toast, confirmDialog } from '../core/ui.js';
import {
  todayISO, dayOf, timeOf, addDays, diffDays, isDay, tzLabel, icon, iconBtn, modal, field, props, errMsg,
} from './util.js';

addStrings({
  en: {
    'it.tab': 'Itinerary',
    'it.add': 'Add activity',
    'it.addOn': 'Add activity on {date}',
    'it.today': 'Today',
    'it.jumpToday': 'Jump to today',
    'it.day': 'Day {n}',
    'it.nothing': 'Nothing planned',
    'it.empty': 'Set trip dates or add legs, stays and activities to see the itinerary.',
    'it.depart': 'Departs {from}',
    'it.arrive': 'Arrives {to}',
    'it.checkin': 'Check-in',
    'it.checkout': 'Check-out',
    'it.nights': '{n} nights',
    'it.night1': '1 night',
    'it.staying': 'Night {n} of {total}',
    'it.nextDay': '+{n}d',
    'it.act.new': 'New activity',
    'it.act.edit': 'Edit activity',
    'it.f.date': 'Date',
    'it.f.time': 'Time',
    'it.f.title': 'Title',
    'it.f.place': 'Place',
    'it.f.link': 'Link',
    'it.f.notes': 'Notes',
    'it.f.timeHint': 'Local time, optional',
    'it.delConfirm': 'Delete activity "{title}"?',
    'it.open': 'Open link',
  },
  pt: {
    'it.tab': 'Roteiro',
    'it.add': 'Adicionar atividade',
    'it.addOn': 'Adicionar atividade em {date}',
    'it.today': 'Hoje',
    'it.jumpToday': 'Ir para hoje',
    'it.day': 'Dia {n}',
    'it.nothing': 'Nada planejado',
    'it.empty': 'Defina as datas da viagem ou adicione trechos, estadias e atividades para ver o roteiro.',
    'it.depart': 'Sai de {from}',
    'it.arrive': 'Chega em {to}',
    'it.checkin': 'Check-in',
    'it.checkout': 'Check-out',
    'it.nights': '{n} noites',
    'it.night1': '1 noite',
    'it.staying': 'Noite {n} de {total}',
    'it.nextDay': '+{n}d',
    'it.act.new': 'Nova atividade',
    'it.act.edit': 'Editar atividade',
    'it.f.date': 'Data',
    'it.f.time': 'Hora',
    'it.f.title': 'Título',
    'it.f.place': 'Local',
    'it.f.link': 'Link',
    'it.f.notes': 'Notas',
    'it.f.timeHint': 'Hora local, opcional',
    'it.delConfirm': 'Apagar a atividade "{title}"?',
    'it.open': 'Abrir link',
  },
});

const ORDER = { checkout: 0, staying: 1, leg: 2, arrive: 2, activity: 3, checkin: 4 };

function timeNode(time, tz, day) {
  if (!time) return h('span', { class: 'it-time it-time-none', 'aria-hidden': 'true' }, '·');
  const lbl = tz ? tzLabel(tz, day) : '';
  return h('span', { class: 'it-time' }, h('time', {}, time), lbl ? h('small', { class: 'it-tz', title: tz }, lbl) : null);
}

/** Build Map<day, entry[]> from the bundle. */
export function buildDays(bundle) {
  const days = new Map();
  const push = (day, e) => {
    if (!isDay(day)) return;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  };
  for (const leg of bundle.legs || []) {
    const dDay = dayOf(leg.departAt);
    const aDay = dayOf(leg.arriveAt);
    push(dDay, { kind: 'leg', time: timeOf(leg.departAt), leg, sameDay: aDay === dDay });
    if (aDay && aDay !== dDay) push(aDay, { kind: 'arrive', time: timeOf(leg.arriveAt), leg, offset: diffDays(dDay, aDay) });
  }
  for (const stay of bundle.stays || []) {
    const ci = dayOf(stay.checkIn);
    const co = dayOf(stay.checkOut);
    const nights = ci && co ? Math.max(0, diffDays(ci, co)) : 0;
    push(ci, { kind: 'checkin', time: timeOf(stay.checkIn), stay, nights });
    for (let i = 1; i < nights && i < 366; i++) push(addDays(ci, i), { kind: 'staying', stay, n: i + 1, total: nights });
    if (co && co !== ci) push(co, { kind: 'checkout', time: timeOf(stay.checkOut), stay });
  }
  for (const act of bundle.activities || []) push(dayOf(act.date), { kind: 'activity', time: act.time || '', act });
  for (const list of days.values()) {
    list.sort((a, b) => {
      const ka = a.time || (a.kind === 'checkout' || a.kind === 'staying' ? '' : '99');
      const kb = b.time || (b.kind === 'checkout' || b.kind === 'staying' ? '' : '99');
      return ka < kb ? -1 : ka > kb ? 1 : ORDER[a.kind] - ORDER[b.kind];
    });
  }
  return days;
}

function legTitle(leg) {
  return `${leg.from || '?'} → ${leg.to || '?'}`;
}
function legSub(leg) {
  return [leg.carrier, leg.number].filter(Boolean).join(' ');
}

function entryNode(e, day, ctx, onEdit, onDelete) {
  if (e.kind === 'leg') {
    const arr = e.sameDay && timeOf(e.leg.arriveAt)
      ? h('span', { class: 'it-arr' }, '→ ', timeNode(timeOf(e.leg.arriveAt), e.leg.toTz, day)) : null;
    return h('li', { class: 'it-ev it-ev-leg' },
      timeNode(e.time, e.leg.fromTz, day),
      h('span', { class: 'it-dot' }, icon(e.leg.mode in { flight: 1, train: 1, bus: 1, car: 1, boat: 1 } ? e.leg.mode : 'flight')),
      h('div', { class: 'it-body' },
        h('strong', {}, legTitle(e.leg)),
        h('span', { class: 'it-meta' }, [t('it.depart', { from: e.leg.from || '' }), legSub(e.leg)].filter(Boolean).join(' · ')),
        arr));
  }
  if (e.kind === 'arrive') {
    return h('li', { class: 'it-ev it-ev-leg' },
      timeNode(e.time, e.leg.toTz, day),
      h('span', { class: 'it-dot' }, icon('pin')),
      h('div', { class: 'it-body' },
        h('strong', {}, t('it.arrive', { to: e.leg.to || '' })),
        h('span', { class: 'it-meta' }, [legTitle(e.leg), legSub(e.leg), e.offset > 0 ? t('it.nextDay', { n: e.offset }) : ''].filter(Boolean).join(' · '))));
  }
  if (e.kind === 'checkin' || e.kind === 'checkout') {
    const isIn = e.kind === 'checkin';
    const nights = isIn && e.nights ? (e.nights === 1 ? t('it.night1') : t('it.nights', { n: e.nights })) : '';
    return h('li', { class: `it-ev it-ev-stay` },
      timeNode(e.time, null, day),
      h('span', { class: 'it-dot' }, icon(isIn ? 'bed' : 'out')),
      h('div', { class: 'it-body' },
        h('strong', {}, `${t(isIn ? 'it.checkin' : 'it.checkout')} · ${e.stay.name || ''}`),
        h('span', { class: 'it-meta' }, [nights, e.stay.address].filter(Boolean).join(' · '))));
  }
  if (e.kind === 'staying') {
    return h('li', { class: 'it-ev it-ev-staying' },
      timeNode('', null, day),
      h('span', { class: 'it-dot it-dot-faint' }, icon('bed')),
      h('div', { class: 'it-body' }, h('span', { class: 'it-meta' }, `${e.stay.name || ''} · ${t('it.staying', { n: e.n, total: e.total })}`)));
  }
  const a = e.act;
  const safeLink = typeof a.link === 'string' && /^https?:\/\//i.test(a.link) ? a.link : null;
  return h('li', { class: 'it-ev it-ev-act' },
    timeNode(a.time, null, day),
    h('span', { class: 'it-dot it-dot-act' }, icon('pin')),
    h('div', { class: 'it-body' },
      h('strong', {}, a.title || ''),
      a.place ? h('span', { class: 'it-meta' }, a.place) : null,
      a.notes ? h('p', { class: 'it-notes' }, a.notes) : null,
      safeLink ? h('a', { href: safeLink, target: '_blank', rel: 'noopener noreferrer', class: 'it-link' }, t('it.open')) : null),
    ctx.canEdit ? h('div', { class: 'it-actions' },
      iconBtn('edit', `${t('f.edit')}: ${a.title || ''}`, () => onEdit(a)),
      iconBtn('trash', `${t('f.delete')}: ${a.title || ''}`, () => onDelete(a))) : null);
}

function activityEditor(trip, values) {
  const isNew = !values.id;
  return modal({
    title: t(isNew ? 'it.act.new' : 'it.act.edit'),
    build(body) {
      const date = props(h('input', { type: 'date', name: 'date', required: '' }), { value: values.date || '' });
      if (trip.startDate) date.min = addDays(trip.startDate, -60);
      const time = props(h('input', { type: 'time', name: 'time' }), { value: values.time || '' });
      const title = props(h('input', { type: 'text', name: 'title', required: '', maxlength: '120' }), { value: values.title || '' });
      const place = props(h('input', { type: 'text', name: 'place', maxlength: '120' }), { value: values.place || '' });
      const link = props(h('input', { type: 'url', name: 'link', maxlength: '1000', placeholder: 'https://' }), { value: values.link || '' });
      const notes = props(h('textarea', { name: 'notes', rows: '3', maxlength: '1000' }), { value: values.notes || '' });
      body.append(
        field(t('it.f.title'), title),
        h('div', { class: 'f-row' }, field(t('it.f.date'), date), field(t('it.f.time'), time, t('it.f.timeHint'))),
        field(t('it.f.place'), place), field(t('it.f.link'), link), field(t('it.f.notes'), notes));
      return {
        async onSubmit() {
          const out = {
            date: date.value, time: time.value || '', title: title.value.trim(), place: place.value.trim(),
            link: link.value.trim(), notes: notes.value.trim(),
          };
          const path = `/trips/${encodeURIComponent(trip.id)}/activities`;
          return isNew ? api('POST', path, out) : api('PUT', `${path}/${encodeURIComponent(values.id)}`, out);
        },
      };
    },
  });
}

export function renderItinerary(container, ctx) {
  const { trip, bundle } = ctx;
  clear(container);
  const days = buildDays(bundle);
  const keys = [...days.keys()];
  let start = trip.startDate;
  let end = trip.endDate || trip.startDate;
  for (const k of keys) {
    if (!start || k < start) start = k;
    if (!end || k > end) end = k;
  }
  const root = h('div', { class: 'f-tab it' });
  container.appendChild(root);

  async function edit(values) {
    try {
      const saved = await activityEditor(trip, values);
      if (saved) { toast(t('f.saved'), 'ok'); await ctx.refresh(); }
    } catch (err) { toast(errMsg(err), 'error'); }
  }
  async function del(a) {
    if (!(await confirmDialog(t('it.delConfirm', { title: a.title || '' })))) return;
    try {
      await api('DELETE', `/trips/${encodeURIComponent(trip.id)}/activities/${encodeURIComponent(a.id)}`);
      toast(t('f.deleted'), 'ok');
      await ctx.refresh();
    } catch (err) { toast(errMsg(err), 'error'); }
  }

  const today = todayISO();
  const tools = h('div', { class: 'f-toolbar' });
  root.appendChild(tools);
  if (!start) {
    root.appendChild(h('p', { class: 'f-empty' }, t('it.empty')));
    if (ctx.canEdit) tools.appendChild(h('button', { type: 'button', class: 'btn pri', onclick: () => edit({ date: today }) }, icon('plus'), t('it.add')));
    return;
  }
  const inRange = today >= start && today <= end;
  if (ctx.canEdit) {
    tools.appendChild(h('button', {
      type: 'button', class: 'btn pri',
      onclick: () => edit({ date: inRange ? today : (trip.startDate || start) }),
    }, icon('plus'), t('it.add')));
  }
  if (inRange) {
    tools.appendChild(h('button', {
      type: 'button', class: 'btn',
      onclick: () => {
        const el = root.querySelector('.it-day.is-today');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.focus({ preventScroll: true }); }
      },
    }, t('it.jumpToday')));
  }

  const list = h('ol', { class: 'it-days' });
  root.appendChild(list);
  let n = 0;
  for (let d = start; d <= end && n < 400; d = addDays(d, 1)) {
    n += 1;
    const evs = days.get(d) || [];
    const isToday = d === today;
    const inTrip = trip.startDate && d >= trip.startDate && d <= (trip.endDate || trip.startDate);
    const dayNo = trip.startDate ? diffDays(trip.startDate, d) + 1 : n;
    const label = fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
    const head = h('div', { class: 'it-head' },
      h('h3', { class: 'it-date' }, h('time', { datetime: d }, label)),
      inTrip ? h('span', { class: 'it-dayno' }, t('it.day', { n: dayNo })) : null,
      isToday ? h('span', { class: 'f-badge f-badge-acc' }, t('it.today')) : null,
      ctx.canEdit ? iconBtn('plus', t('it.addOn', { date: label }), () => edit({ date: d }), 'it-add') : null);
    const cls = ['it-day'];
    if (!evs.length) cls.push('is-empty');
    if (isToday) cls.push('is-today');
    if (d < today) cls.push('is-past');
    if (!inTrip) cls.push('is-outside');
    const li = h('li', { class: cls.join(' '), tabindex: isToday ? '-1' : null }, head,
      evs.length
        ? h('ul', { class: 'it-evs' }, evs.map((e) => entryNode(e, d, ctx, edit, del)))
        : h('p', { class: 'it-nothing' }, t('it.nothing')));
    if (isToday) li.setAttribute('aria-current', 'date');
    else li.removeAttribute('tabindex');
    list.appendChild(li);
  }
}
