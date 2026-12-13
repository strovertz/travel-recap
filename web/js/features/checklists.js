// Checklists tab: trip lists + personal ("mine") lists, templates, optimistic toggles.
import { h, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { t, addStrings, lang } from '../core/i18n.js';
import { toast, confirmDialog } from '../core/ui.js';
import { icon, iconBtn, modal, field, props, bar, errMsg, randomId, section, uid } from './util.js';

addStrings({
  en: {
    'ck.tab': 'Checklists',
    'ck.new': 'New checklist',
    'ck.trip': 'Trip checklists',
    'ck.tripHint': 'Shared with everyone on the trip.',
    'ck.mine': 'My checklists',
    'ck.mineHint': 'Only you see these.',
    'ck.none': 'Nothing here yet.',
    'ck.f.title': 'Name',
    'ck.f.template': 'Start from',
    'ck.f.blank': 'Empty list',
    'ck.f.scope': 'Who sees it',
    'ck.f.scopeTrip': 'Everyone on the trip',
    'ck.f.scopeMine': 'Only me',
    'ck.addItem': 'Add item',
    'ck.addPlaceholder': 'New item',
    'ck.rename': 'Rename list',
    'ck.renameItem': 'Rename item',
    'ck.remove': 'Remove item',
    'ck.delConfirm': 'Delete checklist "{title}"?',
    'ck.progress': '{done} of {total} done',
    'ck.full': 'A checklist holds up to 50 items.',
    'ck.tpl.packing': 'Packing basics',
    'ck.tpl.documents': 'Travel documents',
    'ck.tpl.leaving': 'Before leaving home',
  },
  pt: {
    'ck.tab': 'Checklists',
    'ck.new': 'Nova checklist',
    'ck.trip': 'Checklists da viagem',
    'ck.tripHint': 'Compartilhadas com todos da viagem.',
    'ck.mine': 'Minhas checklists',
    'ck.mineHint': 'Só você vê estas.',
    'ck.none': 'Nada aqui ainda.',
    'ck.f.title': 'Nome',
    'ck.f.template': 'Começar com',
    'ck.f.blank': 'Lista vazia',
    'ck.f.scope': 'Quem vê',
    'ck.f.scopeTrip': 'Todos da viagem',
    'ck.f.scopeMine': 'Só eu',
    'ck.addItem': 'Adicionar item',
    'ck.addPlaceholder': 'Novo item',
    'ck.rename': 'Renomear lista',
    'ck.renameItem': 'Renomear item',
    'ck.remove': 'Remover item',
    'ck.delConfirm': 'Apagar a checklist "{title}"?',
    'ck.progress': '{done} de {total} feitos',
    'ck.full': 'Uma checklist tem no máximo 50 itens.',
    'ck.tpl.packing': 'Mala básica',
    'ck.tpl.documents': 'Documentos de viagem',
    'ck.tpl.leaving': 'Antes de sair de casa',
  },
});

export const TEMPLATES = {
  packing: {
    en: ['Clothes for each day', 'Underwear and socks', 'Sleepwear', 'Comfortable walking shoes', 'Jacket or sweater',
      'Toothbrush and toothpaste', 'Toiletries (travel size)', 'Medication and prescriptions', 'Phone charger',
      'Power adapter', 'Power bank', 'Headphones', 'Sunglasses', 'Reusable water bottle'],
    pt: ['Roupas para cada dia', 'Roupas íntimas e meias', 'Pijama', 'Tênis confortável', 'Casaco ou blusa de frio',
      'Escova e pasta de dente', 'Itens de higiene (tamanho viagem)', 'Remédios e receitas', 'Carregador do celular',
      'Adaptador de tomada', 'Bateria externa', 'Fones de ouvido', 'Óculos de sol', 'Garrafa de água reutilizável'],
  },
  documents: {
    en: ['Passport (valid 6+ months)', 'Visa, if required', 'ID card', 'Boarding passes', 'Hotel confirmations',
      'Travel insurance policy', 'Vaccination certificate', "Driver's license", 'Credit and debit cards', 'Some cash in local currency',
      'Copies of documents (cloud and paper)'],
    pt: ['Passaporte (válido por mais de 6 meses)', 'Visto, se exigido', 'RG', 'Cartões de embarque', 'Confirmações de hotel',
      'Apólice do seguro viagem', 'Certificado de vacinação', 'CNH', 'Cartões de crédito e débito', 'Um pouco de dinheiro em moeda local',
      'Cópias dos documentos (nuvem e papel)'],
  },
  leaving: {
    en: ['Tell the bank about the trip', 'Check in online', 'Download offline maps', 'Set up roaming or eSIM',
      'Water the plants', 'Take out the trash', 'Empty the fridge', 'Unplug electronics', 'Lock windows and doors',
      'Arrange pet care', 'Pause deliveries'],
    pt: ['Avisar o banco da viagem', 'Fazer check-in online', 'Baixar mapas offline', 'Ativar roaming ou eSIM',
      'Regar as plantas', 'Levar o lixo para fora', 'Esvaziar a geladeira', 'Tirar aparelhos da tomada', 'Trancar janelas e portas',
      'Combinar quem cuida do pet', 'Pausar entregas'],
  },
};

const MAX_ITEMS = 50;

function newDialog(canTrip) {
  return modal({
    title: t('ck.new'),
    build(body) {
      const tpl = h('select', {},
        h('option', { value: '' }, t('ck.f.blank')),
        Object.keys(TEMPLATES).map((k) => h('option', { value: k }, t(`ck.tpl.${k}`))));
      const title = h('input', { type: 'text', required: '', maxlength: '120' });
      tpl.addEventListener('change', () => {
        const known = ['', ...Object.keys(TEMPLATES).map((k) => t(`ck.tpl.${k}`))];
        if (known.includes(title.value.trim())) title.value = tpl.value ? t(`ck.tpl.${tpl.value}`) : '';
      });
      const name = uid('scope');
      const opt = (v, label, checked) => h('label', { class: 'f-seg-opt' },
        props(h('input', { type: 'radio', name, value: v }), { checked }), h('span', {}, label));
      const scope = canTrip
        ? h('div', { class: 'f-seg', role: 'radiogroup', 'aria-label': t('ck.f.scope') },
          opt('trip', t('ck.f.scopeTrip'), true), opt('mine', t('ck.f.scopeMine'), false))
        : null;
      body.append(field(t('ck.f.template'), tpl), field(t('ck.f.title'), title),
        scope ? h('div', { class: 'field wide' }, h('span', { class: 'f-label' }, t('ck.f.scope')), scope) : null);
      return {
        onSubmit() {
          const l = lang() === 'pt' ? 'pt' : 'en';
          const texts = tpl.value ? TEMPLATES[tpl.value][l] : [];
          const sel = scope ? scope.querySelector('input:checked').value : 'mine';
          return {
            title: title.value.trim(),
            mine: sel === 'mine',
            items: texts.slice(0, MAX_ITEMS).map((text) => ({ id: randomId(12), text, done: false, doneBy: null })),
          };
        },
      };
    },
  });
}

/** Strip server-only fields and send the full checklist entity. */
function payload(c) {
  return {
    title: c.title, owner: c.owner || null,
    items: c.items.map((i) => ({ id: i.id, text: i.text, done: !!i.done, doneBy: i.done ? (i.doneBy || null) : null })),
  };
}

export function renderChecklists(container, ctx) {
  const { trip, bundle, me } = ctx;
  clear(container);
  const root = h('div', { class: 'f-tab ck' });
  container.appendChild(root);
  const mySub = me && me.sub;
  const all = (bundle.checklists || []).map((c) => ({ ...c, items: (c.items || []).map((i) => ({ ...i })) }));
  const tripLists = all.filter((c) => !c.owner);
  const mine = all.filter((c) => c.owner && c.owner === mySub);
  const path = `/trips/${encodeURIComponent(trip.id)}/checklists`;
  // Serialize writes per checklist so optimistic updates land in order.
  const queues = new Map();
  function save(c) {
    const prev = queues.get(c.id) || Promise.resolve();
    const snapshot = payload(c);
    const p = prev.catch(() => {}).then(() => api('PUT', `${path}/${encodeURIComponent(c.id)}`, snapshot));
    queues.set(c.id, p);
    // Keep the cached bundle in step so switching tabs shows the latest state without a refetch.
    p.then(() => {
      const orig = (bundle.checklists || []).find((x) => x.id === c.id);
      if (orig) { orig.title = snapshot.title; orig.items = snapshot.items.map((i) => ({ ...i })); }
    }, () => {});
    return p;
  }

  async function create() {
    try {
      const res = await newDialog(ctx.canEdit);
      if (!res) return;
      await api('POST', path, { title: res.title, owner: res.mine ? mySub : null, items: res.items });
      toast(t('f.saved'), 'ok');
      await ctx.refresh();
    } catch (err) { toast(errMsg(err), 'error'); }
  }

  // Viewers may still create personal checklists (API: owner === self).
  root.appendChild(h('div', { class: 'f-toolbar' },
    h('button', { type: 'button', class: 'btn pri', onclick: create }, icon('plus'), t('ck.new'))));

  function card(c) {
    const editable = ctx.canEdit || (c.owner && c.owner === mySub);
    const el = h('article', { class: 'ck-card', 'data-id': c.id });
    const titleId = uid('ckt');
    const head = h('header', { class: 'ck-head' });
    const prog = h('div', { class: 'ck-prog' });
    const list = h('ul', { class: 'ck-items' });
    el.append(head, prog, list);

    function renderHead() {
      clear(head);
      head.append(h('h4', { class: 'ck-title', id: titleId }, c.title || '—'));
      if (editable) {
        head.append(h('div', { class: 'ck-head-actions' },
          iconBtn('edit', `${t('ck.rename')}: ${c.title || ''}`, renameList),
          iconBtn('trash', `${t('f.delete')}: ${c.title || ''}`, delList)));
      }
    }
    function renderProg() {
      clear(prog);
      const total = c.items.length;
      const done = c.items.filter((i) => i.done).length;
      const label = t('ck.progress', { done, total });
      prog.append(bar(done, total || 1, label, done === total && total ? 'is-done' : ''), h('small', { class: 'mut' }, label));
    }
    function itemNode(item) {
      const cb = props(h('input', { type: 'checkbox', class: 'ck-cb' }), { checked: !!item.done, disabled: !editable });
      const text = h('span', { class: 'ck-text' }, item.text);
      const li = h('li', { class: `ck-item ${item.done ? 'is-done' : ''}`, 'data-item': item.id },
        h('label', { class: 'ck-label' }, cb, text));
      cb.addEventListener('change', async () => {
        const before = { done: item.done, doneBy: item.doneBy };
        item.done = cb.checked;
        item.doneBy = cb.checked ? mySub : null;
        li.classList.toggle('is-done', item.done);
        renderProg();
        try {
          await save(c);
        } catch (err) {
          item.done = before.done;
          item.doneBy = before.doneBy;
          cb.checked = !!before.done;
          li.classList.toggle('is-done', !!item.done);
          renderProg();
          toast(errMsg(err), 'error');
        }
      });
      if (editable) {
        li.append(h('div', { class: 'ck-item-actions' },
          iconBtn('edit', `${t('ck.renameItem')}: ${item.text}`, () => startRename(item, li, text)),
          iconBtn('x', `${t('ck.remove')}: ${item.text}`, () => removeItem(item))));
      }
      return li;
    }
    function renderItems() {
      clear(list);
      for (const item of c.items) list.appendChild(itemNode(item));
    }
    async function mutate(apply) {
      const backup = c.items.map((i) => ({ ...i }));
      const backupTitle = c.title;
      apply();
      renderHead(); renderItems(); renderProg();
      try {
        await save(c);
      } catch (err) {
        c.items = backup;
        c.title = backupTitle;
        renderHead(); renderItems(); renderProg();
        toast(errMsg(err), 'error');
      }
    }
    function startRename(item, li, textEl) {
      const inp = props(h('input', { type: 'text', class: 'ck-edit', maxlength: '120', 'aria-label': t('ck.renameItem') }), { value: item.text });
      textEl.replaceWith(inp);
      inp.focus();
      inp.select();
      let finished = false;
      const finish = (commit) => {
        if (finished) return;
        finished = true;
        const v = inp.value.trim();
        if (commit && v && v !== item.text) mutate(() => { item.text = v; });
        else renderItems();
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      inp.addEventListener('blur', () => finish(true));
      // Clicking the label would toggle the checkbox; stop that while editing.
      inp.addEventListener('click', (e) => e.preventDefault());
    }
    function removeItem(item) {
      mutate(() => { c.items = c.items.filter((i) => i !== item); });
    }
    async function renameList() {
      const res = await modal({
        title: t('ck.rename'),
        build(body) {
          const inp = props(h('input', { type: 'text', required: '', maxlength: '120' }), { value: c.title || '' });
          body.append(field(t('ck.f.title'), inp));
          return { onSubmit: () => inp.value.trim() };
        },
      });
      if (res && res !== c.title) mutate(() => { c.title = res; });
    }
    async function delList() {
      if (!(await confirmDialog(t('ck.delConfirm', { title: c.title || '' })))) return;
      try {
        await api('DELETE', `${path}/${encodeURIComponent(c.id)}`);
        toast(t('f.deleted'), 'ok');
        await ctx.refresh();
      } catch (err) { toast(errMsg(err), 'error'); }
    }

    renderHead(); renderProg(); renderItems();
    if (editable) {
      const inp = h('input', { type: 'text', maxlength: '120', placeholder: t('ck.addPlaceholder'), 'aria-label': t('ck.addItem') });
      const form = h('form', { class: 'ck-add' }, inp,
        h('button', { type: 'submit', class: 'btn', 'aria-label': t('ck.addItem') }, icon('plus'), h('span', { class: 'ck-add-lbl' }, t('f.add'))));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = inp.value.trim();
        if (!v) return;
        if (c.items.length >= MAX_ITEMS) { toast(t('ck.full'), 'error'); return; }
        inp.value = '';
        mutate(() => { c.items = [...c.items, { id: randomId(12), text: v, done: false, doneBy: null }]; });
        inp.focus();
      });
      el.append(form);
    }
    el.setAttribute('aria-labelledby', titleId);
    return el;
  }

  root.appendChild(section(t('ck.trip'), h('p', { class: 'hint' }, t('ck.tripHint')),
    tripLists.length ? h('div', { class: 'ck-grid' }, tripLists.map(card)) : h('p', { class: 'f-empty' }, t('ck.none'))));
  root.appendChild(section(t('ck.mine'), h('p', { class: 'hint' }, t('ck.mineHint')),
    mine.length ? h('div', { class: 'ck-grid' }, mine.map(card)) : h('p', { class: 'f-empty' }, t('ck.none'))));
}
