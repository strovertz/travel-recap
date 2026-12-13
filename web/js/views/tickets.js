// Trip tab: tickets (order 30) — matrix of legs × members.
import { h, icon } from '../core/dom.js';
import { t, addStrings, fmtDate, fmtMoney } from '../core/i18n.js';
import { api } from '../core/api.js';
import { registerTripTab } from '../core/router.js';
import { openForm, confirmDialog, emptyState, toastError, toast } from '../core/ui.js';
import { sortLegs, modeIcon, sectionHead, CURRENCIES, avatar } from './common.js';

const CABINS = ['economy', 'premium', 'business', 'first'];

addStrings({
  en: {
    'tk.title': 'Tickets', 'tk.empty': 'Add legs first — tickets are per leg and per person.', 'tk.leg': 'Leg',
    'tk.edit': 'Ticket: {who} · {from} → {to}', 'tk.seat': 'Seat', 'tk.cabin': 'Cabin', 'tk.baggage': 'Baggage', 'tk.baggageHint': 'e.g. 1×23kg + carry-on',
    'tk.cabin.economy': 'Economy', 'tk.cabin.premium': 'Premium economy', 'tk.cabin.business': 'Business', 'tk.cabin.first': 'First',
    'tk.add': 'Add', 'tk.none': 'No ticket', 'tk.saved': 'Ticket saved', 'tk.deleteConfirm': 'Remove this ticket?', 'tk.remove': 'Remove ticket',
    'tk.total': 'Total', 'tk.hintViewer': 'You can edit your own tickets.', 'tk.cellLabel': '{who}, {from} → {to}: {state}',
  },
  pt: {
    'tk.title': 'Passagens', 'tk.empty': 'Adicione trechos primeiro — as passagens são por trecho e por pessoa.', 'tk.leg': 'Trecho',
    'tk.edit': 'Passagem: {who} · {from} → {to}', 'tk.seat': 'Assento', 'tk.cabin': 'Cabine', 'tk.baggage': 'Bagagem', 'tk.baggageHint': 'ex.: 1×23kg + mão',
    'tk.cabin.economy': 'Econômica', 'tk.cabin.premium': 'Premium economy', 'tk.cabin.business': 'Executiva', 'tk.cabin.first': 'Primeira',
    'tk.add': 'Adicionar', 'tk.none': 'Sem passagem', 'tk.saved': 'Passagem salva', 'tk.deleteConfirm': 'Remover esta passagem?', 'tk.remove': 'Remover passagem',
    'tk.total': 'Total', 'tk.hintViewer': 'Você pode editar suas próprias passagens.', 'tk.cellLabel': '{who}, {from} → {to}: {state}',
  },
});

function ticketPath(ctx, legId, sub) {
  return `/trips/${encodeURIComponent(ctx.trip.id)}/tickets/${encodeURIComponent(legId)}/${encodeURIComponent(sub)}`;
}

async function editTicket(ctx, leg, member, ticket) {
  const v = await openForm({
    title: t('tk.edit', { who: member.name || member.email, from: leg.from, to: leg.to }),
    fields: [
      { name: 'seat', label: t('tk.seat'), type: 'text', maxlength: 120 },
      { name: 'cabin', label: t('tk.cabin'), type: 'select', options: CABINS.map((c) => ({ value: c, label: t(`tk.cabin.${c}`) })) },
      { name: 'baggage', label: t('tk.baggage'), type: 'text', maxlength: 120, hint: t('tk.baggageHint'), wide: true },
      { name: 'price', label: t('common.price'), type: 'number', min: 0, step: '0.01' },
      { name: 'currency', label: t('common.currency'), type: 'text', maxlength: 3, pattern: '[A-Za-z]{3}', suggestions: CURRENCIES },
    ],
    values: ticket || { currency: ctx.trip.currency },
    deleteLabel: t('tk.remove'),
    onDelete: ticket ? async () => {
      if (!(await confirmDialog(t('tk.deleteConfirm')))) return false;
      try { await api('DELETE', ticketPath(ctx, leg.id, member.sub)); toast(t('common.deleted'), 'ok'); await ctx.refresh(); return true; }
      catch (e) { toastError(e); return false; }
    } : null,
  });
  if (!v) return;
  try {
    await api('PUT', ticketPath(ctx, leg.id, member.sub), {
      legId: leg.id, sub: member.sub, seat: v.seat, cabin: v.cabin || '', baggage: v.baggage,
      price: v.price, currency: (v.currency || ctx.trip.currency || '').toUpperCase() || null, docId: ticket?.docId ?? null,
    });
    toast(t('tk.saved'), 'ok');
    await ctx.refresh();
  } catch (e) { toastError(e); }
}

function cell(ctx, leg, member, ticket) {
  const mayEdit = ctx.canEdit || member.sub === ctx.me?.sub;
  const parts = ticket ? [ticket.seat && `${t('tk.seat')} ${ticket.seat}`, ticket.cabin && t(`tk.cabin.${ticket.cabin}`), ticket.baggage].filter(Boolean) : [];
  const price = ticket?.price != null ? fmtMoney(ticket.price, ticket.currency || ctx.trip.currency) : '';
  const content = ticket
    ? [h('span', { class: 'tk-main' }, parts[0] || '✓'), parts.slice(1).map((p) => h('span', { class: 'tk-sub' }, p)), price ? h('span', { class: 'tk-price' }, price) : null]
    : [h('span', { class: 'tk-empty' }, mayEdit ? [icon('plus', 14), t('tk.add')] : '—')];
  const label = t('tk.cellLabel', { who: member.name || member.email, from: leg.from, to: leg.to, state: ticket ? [...parts, price].filter(Boolean).join(', ') || '✓' : t('tk.none') });
  return h('td', { class: ['tk-cell', ticket ? 'has' : 'none'] },
    mayEdit ? h('button', { type: 'button', class: 'tk-btn', 'aria-label': label, onclick: () => editTicket(ctx, leg, member, ticket) }, content)
      : h('div', { class: 'tk-btn ro', 'aria-label': label, role: 'group' }, content));
}

function render(el, ctx) {
  const legs = sortLegs(ctx.bundle.legs || []);
  const members = (ctx.bundle.members || []).slice().sort((a, b) => (a.sub === ctx.me?.sub ? -1 : b.sub === ctx.me?.sub ? 1 : 0));
  const tickets = new Map((ctx.bundle.tickets || []).map((x) => [`${x.legId}|${x.sub}`, x]));
  el.append(sectionHead(t('tk.title')));
  if (!legs.length) { el.append(emptyState(t('tk.empty'))); return; }
  if (!ctx.canEdit) el.append(h('p', { class: 'mut small' }, t('tk.hintViewer')));

  // per-member totals by currency
  const totals = members.map((m) => {
    const by = {};
    for (const l of legs) { const x = tickets.get(`${l.id}|${m.sub}`); if (x?.price != null) { const c = x.currency || ctx.trip.currency; by[c] = (by[c] || 0) + x.price; } }
    return Object.entries(by).map(([c, a]) => fmtMoney(a, c)).join(' + ');
  });

  el.append(h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': t('tk.title') },
    h('table', { class: 'tk-table' },
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, t('tk.leg')),
        members.map((m) => h('th', { scope: 'col' }, h('span', { class: 'th-member' }, avatar(m.name || m.email, { size: 'sm' }), m.name || m.email))))),
      h('tbody', {}, legs.map((l) => h('tr', {},
        h('th', { scope: 'row', class: 'tk-leg' }, h('span', { class: 'leg-ic' }, modeIcon(l.mode)),
          h('span', {}, h('b', {}, `${l.from} → ${l.to}`), h('small', {}, fmtDate(l.departAt)))),
        members.map((m) => cell(ctx, l, m, tickets.get(`${l.id}|${m.sub}`)))))),
      totals.some(Boolean) ? h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, t('tk.total')), totals.map((x) => h('td', { class: 'num' }, x || '—')))) : null)));
}

registerTripTab({ id: 'tickets', label: { en: 'Tickets', pt: 'Passagens' }, order: 30, render });
