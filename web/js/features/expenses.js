// Expenses tab: list, editor with equal/custom split, balances, settle-up and category totals.
import { h, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { t, addStrings, fmtDate, fmtMoney } from '../core/i18n.js';
import { toast, confirmDialog } from '../core/ui.js';
import {
  todayISO, toCents, fromCents, equalSplit, memberNames, icon, iconBtn, modal, field, props, section, bar, errMsg, uid,
} from './util.js';

export const CATEGORIES = ['food', 'transport', 'lodging', 'activities', 'shopping', 'fees', 'other'];

addStrings({
  en: {
    'ex.tab': 'Expenses',
    'ex.add': 'Add expense',
    'ex.new': 'New expense',
    'ex.edit': 'Edit expense',
    'ex.empty': 'No expenses yet.',
    'ex.list': 'All expenses',
    'ex.balances': 'Balances',
    'ex.balancesHint': 'Only expenses in {currency} are counted.',
    'ex.settle': 'Settle up',
    'ex.settled': 'Everyone is settled up.',
    'ex.pays': '{from} pays {to}',
    'ex.byCategory': 'By category',
    'ex.other': 'Other currencies',
    'ex.otherHint': 'Not included in balances.',
    'ex.total': 'Total',
    'ex.paidBy': 'Paid by {name}',
    'ex.splitN': 'split {n} ways',
    'ex.splitWith': 'Split: {names}',
    'ex.f.title': 'Description',
    'ex.f.date': 'Date',
    'ex.f.category': 'Category',
    'ex.f.amount': 'Amount',
    'ex.f.currency': 'Currency',
    'ex.f.paidBy': 'Paid by',
    'ex.f.split': 'Split',
    'ex.f.equal': 'Equally',
    'ex.f.custom': 'Custom amounts',
    'ex.f.among': 'Between',
    'ex.f.all': 'All',
    'ex.f.none': 'None',
    'ex.f.remaining': 'Left to assign: {amount}',
    'ex.f.over': 'Over by {amount}',
    'ex.f.ok': 'Split adds up',
    'ex.f.pickOne': 'Select at least one person.',
    'ex.f.each': '{amount} each',
    'ex.f.currencyHint': '3-letter code, e.g. EUR',
    'ex.delConfirm': 'Delete expense "{title}"?',
    'ex.paid': 'paid {amount}',
    'ex.share': 'share {amount}',
    'ex.cat.food': 'Food',
    'ex.cat.transport': 'Transport',
    'ex.cat.lodging': 'Lodging',
    'ex.cat.activities': 'Activities',
    'ex.cat.shopping': 'Shopping',
    'ex.cat.fees': 'Fees',
    'ex.cat.other': 'Other',
  },
  pt: {
    'ex.tab': 'Despesas',
    'ex.add': 'Adicionar despesa',
    'ex.new': 'Nova despesa',
    'ex.edit': 'Editar despesa',
    'ex.empty': 'Nenhuma despesa ainda.',
    'ex.list': 'Todas as despesas',
    'ex.balances': 'Saldos',
    'ex.balancesHint': 'Só entram despesas em {currency}.',
    'ex.settle': 'Acertar contas',
    'ex.settled': 'Ninguém deve nada.',
    'ex.pays': '{from} paga a {to}',
    'ex.byCategory': 'Por categoria',
    'ex.other': 'Outras moedas',
    'ex.otherHint': 'Fora dos saldos.',
    'ex.total': 'Total',
    'ex.paidBy': 'Pago por {name}',
    'ex.splitN': 'dividido em {n}',
    'ex.splitWith': 'Divisão: {names}',
    'ex.f.title': 'Descrição',
    'ex.f.date': 'Data',
    'ex.f.category': 'Categoria',
    'ex.f.amount': 'Valor',
    'ex.f.currency': 'Moeda',
    'ex.f.paidBy': 'Pago por',
    'ex.f.split': 'Divisão',
    'ex.f.equal': 'Em partes iguais',
    'ex.f.custom': 'Valores personalizados',
    'ex.f.among': 'Entre',
    'ex.f.all': 'Todos',
    'ex.f.none': 'Nenhum',
    'ex.f.remaining': 'Falta distribuir: {amount}',
    'ex.f.over': 'Passou {amount}',
    'ex.f.ok': 'A divisão fecha',
    'ex.f.pickOne': 'Escolha ao menos uma pessoa.',
    'ex.f.each': '{amount} cada',
    'ex.f.currencyHint': 'Código de 3 letras, ex.: EUR',
    'ex.delConfirm': 'Apagar a despesa "{title}"?',
    'ex.paid': 'pagou {amount}',
    'ex.share': 'parte {amount}',
    'ex.cat.food': 'Comida',
    'ex.cat.transport': 'Transporte',
    'ex.cat.lodging': 'Hospedagem',
    'ex.cat.activities': 'Passeios',
    'ex.cat.shopping': 'Compras',
    'ex.cat.fees': 'Taxas',
    'ex.cat.other': 'Outros',
  },
});

const catLabel = (c) => (CATEGORIES.includes(c) ? t(`ex.cat.${c}`) : (c || t('ex.cat.other')));

/** Net balance per sub (cents) over expenses in `currency`: paid - owed. */
export function computeBalances(expenses, currency) {
  const bal = new Map();
  const add = (sub, c) => { if (sub) bal.set(sub, (bal.get(sub) || 0) + c); };
  for (const e of expenses) {
    if ((e.currency || currency) !== currency) continue;
    add(e.paidBy, toCents(e.amount));
    for (const s of e.split || []) add(s.sub, -toCents(s.amount));
  }
  return bal;
}

/** Greedy minimal transfers: largest debtor pays largest creditor. Input Map<sub, cents>. */
export function settleUp(balances) {
  const debt = [];
  const cred = [];
  for (const [sub, c] of balances) {
    if (c < 0) debt.push({ sub, c: -c });
    else if (c > 0) cred.push({ sub, c });
  }
  const out = [];
  while (debt.length && cred.length) {
    debt.sort((a, b) => b.c - a.c);
    cred.sort((a, b) => b.c - a.c);
    const d = debt[0];
    const k = cred[0];
    const x = Math.min(d.c, k.c);
    if (x > 0) out.push({ from: d.sub, to: k.sub, amount: fromCents(x) });
    d.c -= x;
    k.c -= x;
    if (d.c <= 0) debt.shift();
    if (k.c <= 0) cred.shift();
  }
  return out;
}

function expenseEditor(ctx, values) {
  const { trip, bundle, me } = ctx;
  const isNew = !values.id;
  const members = (bundle.members || []).slice();
  // Keep former members that appear in this expense so editing never drops them silently.
  const known = new Set(members.map((m) => m.sub));
  const nameOf = memberNames(bundle);
  for (const s of [values.paidBy, ...(values.split || []).map((x) => x.sub)]) {
    if (s && !known.has(s)) { known.add(s); members.push({ sub: s, name: nameOf(s) }); }
  }
  return modal({
    title: t(isNew ? 'ex.new' : 'ex.edit'),
    build(body, ctl) {
      const title = props(h('input', { type: 'text', required: '', maxlength: '120', autocomplete: 'off' }), { value: values.title || '' });
      const date = props(h('input', { type: 'date', required: '' }), { value: values.date || todayISO() });
      const cat = h('select', {}, CATEGORIES.map((c) => h('option', { value: c }, catLabel(c))));
      cat.value = values.category && CATEGORIES.includes(values.category) ? values.category : 'food';
      const amount = props(h('input', { type: 'number', required: '', min: '0.01', step: '0.01', inputmode: 'decimal' }),
        { value: values.amount != null ? String(values.amount) : '' });
      const currency = props(h('input', {
        type: 'text', required: '', maxlength: '3', minlength: '3', pattern: '[A-Za-z]{3}', autocapitalize: 'characters', class: 'ex-cur',
      }), { value: values.currency || trip.currency || 'USD' });
      const paidBy = h('select', {}, members.map((m) => h('option', { value: m.sub }, m.name || m.email || m.sub)));
      paidBy.value = values.paidBy || (me && me.sub) || (members[0] && members[0].sub) || '';

      // Split mode: equal if existing split is equal over its members.
      const existing = values.split || [];
      let mode = 'equal';
      if (existing.length && values.amount != null) {
        // Equal = every share within one cent of the others (rounding may land on any member).
        const cents = existing.map((s) => toCents(s.amount));
        if (Math.max(...cents) - Math.min(...cents) > 1) mode = 'custom';
      }
      const selected = new Set(existing.length ? existing.map((s) => s.sub) : members.map((m) => m.sub));
      const custom = new Map(existing.map((s) => [s.sub, String(s.amount)]));

      const name = uid('split');
      const radio = (v, label) => {
        const r = props(h('input', { type: 'radio', name, value: v }), { checked: mode === v });
        r.addEventListener('change', () => { if (r.checked) { mode = v; renderSplit(); } });
        return h('label', { class: 'f-seg-opt' }, r, h('span', {}, label));
      };
      const seg = h('div', { class: 'f-seg', role: 'radiogroup', 'aria-label': t('ex.f.split') },
        radio('equal', t('ex.f.equal')), radio('custom', t('ex.f.custom')));
      const splitBox = h('div', { class: 'ex-split' });
      const status = h('p', { class: 'ex-status', 'aria-live': 'polite' });

      function cur() { return (currency.value || trip.currency || 'USD').toUpperCase(); }
      function money(n) {
        try { return fmtMoney(n, cur()); } catch { return `${Number(n).toFixed(2)} ${cur()}`; }
      }

      function validate() {
        const total = toCents(amount.value);
        if (mode === 'equal') {
          const n = selected.size;
          if (!n) { status.textContent = t('ex.f.pickOne'); status.className = 'ex-status is-bad'; ctl.setValid(false); return; }
          const each = total > 0 ? money(fromCents(Math.floor(total / n))) : money(0);
          status.textContent = t('ex.f.each', { amount: each });
          status.className = 'ex-status';
          ctl.setValid(true);
          return;
        }
        let sum = 0;
        for (const m of members) sum += toCents(custom.get(m.sub) || 0);
        const diff = total - sum;
        if (Math.abs(diff) < 1 && total > 0) {
          status.textContent = t('ex.f.ok');
          status.className = 'ex-status is-ok';
          ctl.setValid(true);
        } else {
          status.textContent = diff > 0 ? t('ex.f.remaining', { amount: money(fromCents(diff)) }) : t('ex.f.over', { amount: money(fromCents(-diff)) });
          status.className = 'ex-status is-bad';
          ctl.setValid(false);
        }
      }

      function renderSplit() {
        clear(splitBox);
        if (mode === 'equal') {
          const boxes = members.map((m) => {
            const cb = props(h('input', { type: 'checkbox', value: m.sub }), { checked: selected.has(m.sub) });
            cb.addEventListener('change', () => { if (cb.checked) selected.add(m.sub); else selected.delete(m.sub); validate(); });
            return h('label', { class: 'check' }, cb, h('span', {}, m.name || m.email || m.sub));
          });
          const all = h('button', { type: 'button', class: 'f-link', onclick: () => { members.forEach((m) => selected.add(m.sub)); renderSplit(); } }, t('ex.f.all'));
          const none = h('button', { type: 'button', class: 'f-link', onclick: () => { selected.clear(); renderSplit(); } }, t('ex.f.none'));
          splitBox.append(h('fieldset', { class: 'f-fieldset' },
            h('legend', {}, t('ex.f.among'), ' ', all, ' · ', none), ...boxes));
        } else {
          const rows = members.map((m) => {
            const inp = props(h('input', {
              type: 'number', min: '0', step: '0.01', inputmode: 'decimal', 'aria-label': m.name || m.sub, class: 'ex-amt',
            }), { value: custom.get(m.sub) || '' });
            inp.addEventListener('input', () => { custom.set(m.sub, inp.value); validate(); });
            return h('label', { class: 'ex-row' }, h('span', {}, m.name || m.email || m.sub), inp);
          });
          splitBox.append(h('div', { class: 'ex-rows' }, ...rows));
        }
        validate();
      }
      amount.addEventListener('input', validate);
      currency.addEventListener('input', validate);

      body.append(
        field(t('ex.f.title'), title),
        h('div', { class: 'f-row' }, field(t('ex.f.amount'), amount), field(t('ex.f.currency'), currency)),
        h('div', { class: 'f-row' }, field(t('ex.f.date'), date), field(t('ex.f.category'), cat)),
        field(t('ex.f.paidBy'), paidBy),
        h('div', { class: 'field wide' }, h('span', { class: 'f-label' }, t('ex.f.split')), seg),
        splitBox, status);
      // When switching to custom with nothing entered yet, prefill with an equal split.
      seg.addEventListener('change', () => {
        if (mode === 'custom' && ![...custom.values()].some((v) => Number(v) > 0) && toCents(amount.value) > 0) {
          for (const s of equalSplit(amount.value, [...selected])) custom.set(s.sub, String(s.amount));
          renderSplit();
        }
      });
      renderSplit();

      return {
        async onSubmit() {
          const amt = fromCents(toCents(amount.value));
          let split;
          if (mode === 'equal') split = equalSplit(amt, members.map((m) => m.sub).filter((s) => selected.has(s)));
          else split = members.map((m) => ({ sub: m.sub, amount: fromCents(toCents(custom.get(m.sub) || 0)) })).filter((s) => s.amount > 0);
          const out = {
            title: title.value.trim(), date: date.value, category: cat.value, amount: amt,
            currency: cur(), paidBy: paidBy.value, split,
          };
          const path = `/trips/${encodeURIComponent(trip.id)}/expenses`;
          return isNew ? api('POST', path, out) : api('PUT', `${path}/${encodeURIComponent(values.id)}`, out);
        },
      };
    },
  });
}

export function renderExpenses(container, ctx) {
  const { trip, bundle, me } = ctx;
  clear(container);
  const root = h('div', { class: 'f-tab ex' });
  container.appendChild(root);
  const tc = trip.currency || 'USD';
  const nameOf = memberNames(bundle);
  const label = (sub) => (me && sub === me.sub ? `${nameOf(sub)} (${t('f.you')})` : nameOf(sub));
  const expenses = (bundle.expenses || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  async function edit(values) {
    try {
      const saved = await expenseEditor(ctx, values);
      if (saved) { toast(t('f.saved'), 'ok'); await ctx.refresh(); }
    } catch (err) { toast(errMsg(err), 'error'); }
  }
  async function del(e) {
    if (!(await confirmDialog(t('ex.delConfirm', { title: e.title || '' })))) return;
    try {
      await api('DELETE', `/trips/${encodeURIComponent(trip.id)}/expenses/${encodeURIComponent(e.id)}`);
      toast(t('f.deleted'), 'ok');
      await ctx.refresh();
    } catch (err) { toast(errMsg(err), 'error'); }
  }

  if (ctx.canEdit) {
    const today = todayISO();
    const def = trip.startDate && trip.endDate && (today < trip.startDate || today > trip.endDate) ? trip.startDate : today;
    root.appendChild(h('div', { class: 'f-toolbar' },
      h('button', { type: 'button', class: 'btn pri', onclick: () => edit({ date: def, currency: tc }) }, icon('plus'), t('ex.add'))));
  }
  if (!expenses.length) {
    root.appendChild(h('p', { class: 'f-empty' }, t('ex.empty')));
    return;
  }

  const inTrip = expenses.filter((e) => (e.currency || tc) === tc);
  const others = expenses.filter((e) => (e.currency || tc) !== tc);

  // Summary: total + balances + settle up
  const total = inTrip.reduce((s, e) => s + toCents(e.amount), 0);
  const bal = computeBalances(inTrip, tc);
  for (const m of bundle.members || []) if (!bal.has(m.sub)) bal.set(m.sub, 0);
  const paid = new Map();
  const share = new Map();
  for (const e of inTrip) {
    paid.set(e.paidBy, (paid.get(e.paidBy) || 0) + toCents(e.amount));
    for (const s of e.split || []) share.set(s.sub, (share.get(s.sub) || 0) + toCents(s.amount));
  }
  const balRows = [...bal.entries()].sort((a, b) => b[1] - a[1]).map(([sub, c]) =>
    h('li', { class: `ex-bal ${c > 0 ? 'is-pos' : c < 0 ? 'is-neg' : ''}` },
      h('span', { class: 'ex-bal-name' }, label(sub),
        h('small', { class: 'mut' }, ` ${t('ex.paid', { amount: fmtMoney(fromCents(paid.get(sub) || 0), tc) })} · ${t('ex.share', { amount: fmtMoney(fromCents(share.get(sub) || 0), tc) })}`)),
      h('strong', { class: 'ex-bal-amt' }, `${c > 0 ? '+' : c < 0 ? '−' : ''}${fmtMoney(Math.abs(fromCents(c)), tc)}`)));
  const transfers = settleUp(bal);

  root.appendChild(h('div', { class: 'ex-total' },
    h('span', { class: 'mut' }, t('ex.total')), h('strong', { class: 'ex-total-amt' }, fmtMoney(fromCents(total), tc))));

  root.appendChild(section(t('ex.balances'),
    h('p', { class: 'hint' }, t('ex.balancesHint', { currency: tc })),
    h('ul', { class: 'ex-bals' }, balRows)));

  root.appendChild(section(t('ex.settle'),
    transfers.length
      ? h('ul', { class: 'ex-transfers' }, transfers.map((x) => h('li', {},
        h('span', {}, t('ex.pays', { from: label(x.from), to: label(x.to) })),
        h('strong', {}, fmtMoney(x.amount, tc)))))
      : h('p', { class: 'mut' }, t('ex.settled'))));

  // Category totals (trip currency)
  if (inTrip.length) {
    const byCat = new Map();
    for (const e of inTrip) {
      const c = CATEGORIES.includes(e.category) ? e.category : 'other';
      byCat.set(c, (byCat.get(c) || 0) + toCents(e.amount));
    }
    const max = Math.max(...byCat.values());
    root.appendChild(section(t('ex.byCategory'), h('ul', { class: 'ex-cats' },
      [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => h('li', { class: 'ex-cat' },
        h('span', { class: `ex-chip ex-chip-${c}` }, catLabel(c)),
        bar(v, max, catLabel(c)),
        h('strong', {}, fmtMoney(fromCents(v), tc)))))));
  }

  // List grouped by date
  const groups = new Map();
  for (const e of expenses) {
    if (!groups.has(e.date)) groups.set(e.date, []);
    groups.get(e.date).push(e);
  }
  const listSec = section(t('ex.list'));
  for (const [d, list] of groups) {
    listSec.appendChild(h('h4', { class: 'ex-date' }, d ? fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—'));
    listSec.appendChild(h('ul', { class: 'ex-list' }, list.map((e) => {
      const n = (e.split || []).length;
      const names = (e.split || []).map((s) => nameOf(s.sub)).join(', ');
      return h('li', { class: 'ex-item' },
        h('div', { class: 'ex-main' },
          h('strong', { class: 'ex-title' }, e.title || '—'),
          h('span', { class: 'mut ex-meta' },
            h('span', { class: `ex-chip ex-chip-${CATEGORIES.includes(e.category) ? e.category : 'other'}` }, catLabel(e.category)), ' ',
            t('ex.paidBy', { name: label(e.paidBy) }), n ? ` · ${t('ex.splitN', { n })}` : ''),
          n ? h('small', { class: 'mut ex-names' }, t('ex.splitWith', { names })) : null),
        h('strong', { class: `ex-amt ${(e.currency || tc) !== tc ? 'is-foreign' : ''}` }, fmtMoney(e.amount, e.currency || tc)),
        ctx.canEdit ? h('div', { class: 'ex-actions' },
          iconBtn('edit', `${t('f.edit')}: ${e.title || ''}`, () => edit(e)),
          iconBtn('trash', `${t('f.delete')}: ${e.title || ''}`, () => del(e))) : null);
    })));
  }
  root.appendChild(listSec);

  if (others.length) {
    const per = new Map();
    for (const e of others) per.set(e.currency, (per.get(e.currency) || 0) + toCents(e.amount));
    root.appendChild(section(t('ex.other'),
      h('p', { class: 'hint' }, t('ex.otherHint')),
      h('ul', { class: 'ex-transfers' }, [...per.entries()].map(([c, v]) => h('li', {},
        h('span', {}, `${c} · ${others.filter((e) => e.currency === c).length}×`), h('strong', {}, fmtMoney(fromCents(v), c)))))));
  }
}
