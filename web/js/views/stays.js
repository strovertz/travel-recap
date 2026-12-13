// Trip tab: stays (order 40) — cards, room assignments, nights, map link.
import { h, icon } from '../core/dom.js';
import { t, tn, addStrings, fmtMoney } from '../core/i18n.js';
import { api } from '../core/api.js';
import { registerTripTab } from '../core/router.js';
import { openForm, confirmDialog, emptyState, toastError, toast } from '../core/ui.js';
import { sectionHead, daysBetween, dateRange, memberName, avatar, CURRENCIES } from './common.js';

const KINDS = ['hotel', 'rental', 'friends', 'other'];

addStrings({
  en: {
    'st.title': 'Stays', 'st.add': 'Add stay', 'st.edit': 'Edit stay', 'st.empty': 'No stays yet. Add hotels, rentals or friends’ places.',
    'st.kind': 'Type', 'st.kind.hotel': 'Hotel', 'st.kind.rental': 'Rental', 'st.kind.friends': 'Friends & family', 'st.kind.other': 'Other',
    'st.name': 'Name', 'st.address': 'Address', 'st.lat': 'Latitude', 'st.lon': 'Longitude', 'st.coordsHint': 'Optional — for a precise map pin',
    'st.checkIn': 'Check-in', 'st.checkOut': 'Check-out', 'st.confirmation': 'Confirmation code', 'st.saved': 'Stay saved',
    'st.outBeforeIn': 'Check-out must be after check-in.', 'st.deleteConfirm': 'Delete stay “{name}”?', 'st.map': 'Map',
    'st.rooms': 'Rooms', 'st.addRoom': 'Add room', 'st.editRoom': 'Edit room', 'st.roomName': 'Room name', 'st.roomNameHint': 'e.g. Room 1, Double, Sofa bed',
    'st.who': 'Who sleeps here', 'st.noRooms': 'No rooms assigned.', 'st.removeRoom': 'Remove room', 'st.unassigned': 'Not assigned: {names}',
    'st.mapLabel': 'Open {name} on OpenStreetMap (new tab)', 'st.roomEdit': 'Edit room {name}', 'st.roomN': 'Room {n}',
  },
  pt: {
    'st.title': 'Hospedagens', 'st.add': 'Adicionar hospedagem', 'st.edit': 'Editar hospedagem', 'st.empty': 'Nenhuma hospedagem ainda. Adicione hotéis, aluguéis ou casas de amigos.',
    'st.kind': 'Tipo', 'st.kind.hotel': 'Hotel', 'st.kind.rental': 'Aluguel', 'st.kind.friends': 'Amigos e família', 'st.kind.other': 'Outro',
    'st.name': 'Nome', 'st.address': 'Endereço', 'st.lat': 'Latitude', 'st.lon': 'Longitude', 'st.coordsHint': 'Opcional — para um pino exato no mapa',
    'st.checkIn': 'Check-in', 'st.checkOut': 'Check-out', 'st.confirmation': 'Código de confirmação', 'st.saved': 'Hospedagem salva',
    'st.outBeforeIn': 'O check-out deve ser depois do check-in.', 'st.deleteConfirm': 'Apagar a hospedagem “{name}”?', 'st.map': 'Mapa',
    'st.rooms': 'Quartos', 'st.addRoom': 'Adicionar quarto', 'st.editRoom': 'Editar quarto', 'st.roomName': 'Nome do quarto', 'st.roomNameHint': 'ex.: Quarto 1, Casal, Sofá-cama',
    'st.who': 'Quem dorme aqui', 'st.noRooms': 'Nenhum quarto definido.', 'st.removeRoom': 'Remover quarto', 'st.unassigned': 'Sem quarto: {names}',
    'st.mapLabel': 'Abrir {name} no OpenStreetMap (nova aba)', 'st.roomEdit': 'Editar quarto {name}', 'st.roomN': 'Quarto {n}',
  },
});

function base(ctx) { return `/trips/${encodeURIComponent(ctx.trip.id)}/stays`; }

export function mapUrl(stay) {
  if (stay.lat != null && stay.lon != null && stay.lat !== '' && stay.lon !== '') {
    const lat = Number(stay.lat), lon = Number(stay.lon);
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  }
  const q = [stay.address, stay.address ? null : stay.name].filter(Boolean).join(', ');
  return q ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}` : null;
}

function stayFields() {
  return [
    { name: 'kind', label: t('st.kind'), type: 'select', required: true, options: KINDS.map((k) => ({ value: k, label: t(`st.kind.${k}`) })) },
    { name: 'name', label: t('st.name'), type: 'text', required: true, maxlength: 120 },
    { name: 'address', label: t('st.address'), type: 'text', maxlength: 120, wide: true },
    { name: 'checkIn', label: t('st.checkIn'), type: 'date', required: true },
    { name: 'checkOut', label: t('st.checkOut'), type: 'date', required: true },
    { name: 'lat', label: t('st.lat'), type: 'number', min: -90, max: 90, step: 'any', hint: t('st.coordsHint') },
    { name: 'lon', label: t('st.lon'), type: 'number', min: -180, max: 180, step: 'any' },
    { name: 'price', label: t('common.price'), type: 'number', min: 0, step: '0.01' },
    { name: 'currency', label: t('common.currency'), type: 'text', maxlength: 3, pattern: '[A-Za-z]{3}', suggestions: CURRENCIES },
    { name: 'confirmation', label: t('st.confirmation'), type: 'text', maxlength: 120, wide: true },
    { name: 'notes', label: t('common.notes'), type: 'textarea', maxlength: 1000, wide: true },
  ];
}

function payload(stay, v) {
  const s = { ...stay, ...v };
  return {
    kind: s.kind, name: s.name, address: s.address || '', lat: s.lat ?? null, lon: s.lon ?? null,
    checkIn: s.checkIn, checkOut: s.checkOut, rooms: s.rooms || [], price: s.price ?? null,
    currency: s.currency ? String(s.currency).toUpperCase() : null, confirmation: s.confirmation || '', notes: s.notes || '',
  };
}

async function deleteStay(ctx, stay) {
  if (!(await confirmDialog(t('st.deleteConfirm', { name: stay.name })))) return false;
  try { await api('DELETE', `${base(ctx)}/${encodeURIComponent(stay.id)}`); toast(t('common.deleted'), 'ok'); await ctx.refresh(); return true; }
  catch (e) { toastError(e); return false; }
}

export async function editStay(ctx, stay) {
  const t0 = ctx.trip;
  const v = await openForm({
    title: stay ? t('st.edit') : t('st.add'),
    fields: stayFields(),
    values: stay || { kind: 'hotel', checkIn: t0.startDate, checkOut: t0.endDate, currency: t0.currency },
    validate: (x) => (x.checkIn && x.checkOut && x.checkOut <= x.checkIn ? t('st.outBeforeIn') : null),
    onDelete: stay ? () => deleteStay(ctx, stay) : null,
  });
  if (!v) return;
  try {
    if (stay) await api('PUT', `${base(ctx)}/${encodeURIComponent(stay.id)}`, payload(stay, v));
    else await api('POST', base(ctx), payload({ rooms: [] }, v));
    toast(t('st.saved'), 'ok');
    await ctx.refresh();
  } catch (e) { toastError(e); }
}

async function editRoom(ctx, stay, index) {
  const rooms = (stay.rooms || []).map((r) => ({ name: r.name, members: [...(r.members || [])] }));
  const room = index != null ? rooms[index] : null;
  const opts = (ctx.bundle.members || []).map((m) => ({ value: m.sub, label: m.name || m.email || m.sub }));
  let removed = false;
  const v = await openForm({
    title: room ? t('st.editRoom') : t('st.addRoom'),
    fields: [
      { name: 'name', label: t('st.roomName'), type: 'text', required: true, maxlength: 120, hint: t('st.roomNameHint') },
      { name: 'members', label: t('st.who'), type: 'members', options: opts },
    ],
    values: room || { name: t('st.roomN', { n: rooms.length + 1 }), members: [] },
    deleteLabel: t('st.removeRoom'),
    onDelete: room ? async () => { removed = true; rooms.splice(index, 1); await save(); return true; } : null,
  });
  async function save() {
    try { await api('PUT', `${base(ctx)}/${encodeURIComponent(stay.id)}`, payload(stay, { rooms })); toast(t('st.saved'), 'ok'); await ctx.refresh(); }
    catch (e) { toastError(e); }
  }
  if (!v || removed) return;
  // A person sleeps in one room per stay: drop them from other rooms.
  for (const r of rooms) r.members = r.members.filter((s) => !v.members.includes(s));
  if (room) rooms[index] = { name: v.name, members: v.members };
  else rooms.push({ name: v.name, members: v.members });
  await save();
}

function stayCard(ctx, stay) {
  const nights = daysBetween(stay.checkIn, stay.checkOut);
  const url = mapUrl(stay);
  const assigned = new Set((stay.rooms || []).flatMap((r) => r.members || []));
  const unassigned = (ctx.bundle.members || []).filter((m) => !assigned.has(m.sub));
  return h('li', { class: 'card stay' },
    h('div', { class: 'stay-top' },
      h('span', { class: 'badge' }, t(`st.kind.${stay.kind}`) || stay.kind),
      nights != null ? h('span', { class: 'mut small' }, tn('nights', nights)) : null,
      h('span', { class: 'grow' }),
      ctx.canEdit ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('common.edit')}: ${stay.name}`, onclick: () => editStay(ctx, stay) }, icon('edit', 18)) : null),
    h('h3', {}, stay.name),
    h('p', { class: 'stay-dates' }, icon('bed', 16), dateRange(stay.checkIn, stay.checkOut)),
    stay.address ? h('p', { class: 'mut small' }, stay.address) : null,
    h('div', { class: 'stay-meta' },
      url ? h('a', { class: 'chip', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': t('st.mapLabel', { name: stay.name }) }, icon('map', 16), t('st.map'), icon('ext', 14)) : null,
      stay.price != null ? h('span', { class: 'chip ghost' }, fmtMoney(stay.price, stay.currency || ctx.trip.currency)) : null,
      stay.confirmation ? h('span', { class: 'chip ghost' }, `# ${stay.confirmation}`) : null),
    h('div', { class: 'rooms' },
      h('h4', {}, t('st.rooms')),
      (stay.rooms || []).length ? h('ul', {}, stay.rooms.map((r, i) => h('li', { class: 'room' },
        h('span', { class: 'room-name' }, r.name),
        h('span', { class: 'room-people' }, (r.members || []).map((s) => h('span', { class: 'person' }, avatar(memberName(ctx.bundle, s), { size: 'xs' }), memberName(ctx.bundle, s)))),
        ctx.canEdit ? h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': t('st.roomEdit', { name: r.name }), onclick: () => editRoom(ctx, stay, i) }, icon('edit', 16)) : null)))
        : h('p', { class: 'mut small' }, t('st.noRooms')),
      unassigned.length && (stay.rooms || []).length ? h('p', { class: 'mut small' }, t('st.unassigned', { names: unassigned.map((m) => m.name || m.email).join(', ') })) : null,
      ctx.canEdit ? h('button', { type: 'button', class: 'btn sm', onclick: () => editRoom(ctx, stay) }, icon('plus', 16), t('st.addRoom')) : null),
    stay.notes ? h('p', { class: 'small stay-notes' }, stay.notes) : null);
}

function render(el, ctx) {
  const stays = (ctx.bundle.stays || []).slice().sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)));
  el.append(sectionHead(t('st.title'),
    ctx.canEdit ? h('button', { type: 'button', class: 'btn pri', onclick: () => editStay(ctx) }, icon('plus', 18), t('st.add')) : null));
  if (!stays.length) {
    el.append(emptyState(t('st.empty'), ctx.canEdit ? t('st.add') : null, ctx.canEdit ? () => editStay(ctx) : null));
    return;
  }
  el.append(h('ul', { class: 'stay-grid' }, stays.map((s) => stayCard(ctx, s))));
}

registerTripTab({ id: 'stays', label: { en: 'Stays', pt: 'Hospedagens' }, order: 40, render });
