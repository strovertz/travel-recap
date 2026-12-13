// Settings section: email reminders.
import { h, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { t, addStrings } from '../core/i18n.js';
import { toast } from '../core/ui.js';
import { props, errMsg, uid } from './util.js';

addStrings({
  en: {
    'rm.section': 'Reminders',
    'rm.intro': 'We email you a short summary in the morning. Nothing else, no marketing.',
    'rm.email': 'Email reminders',
    'rm.legs': 'Remind me about legs and stays',
    'rm.day1': '1 day before',
    'rm.day7': '7 days before',
    'rm.docs': 'Documents: {n} days before they expire.',
    'rm.save': 'Save reminders',
    'rm.saved': 'Reminders saved',
  },
  pt: {
    'rm.section': 'Lembretes',
    'rm.intro': 'Mandamos um resumo curto por e-mail de manhã. Só isso, sem marketing.',
    'rm.email': 'Lembretes por e-mail',
    'rm.legs': 'Lembrar de trechos e estadias',
    'rm.day1': '1 dia antes',
    'rm.day7': '7 dias antes',
    'rm.docs': 'Documentos: {n} dias antes de vencer.',
    'rm.save': 'Salvar lembretes',
    'rm.saved': 'Lembretes salvos',
  },
});

export function renderReminders(container, { me, refresh }) {
  clear(container);
  const r = (me && me.reminders) || { email: true, legDays: [1, 7], docDays: 30 };
  const legDays = new Set(Array.isArray(r.legDays) ? r.legDays : [1, 7]);
  const emailId = uid('rm');
  const email = props(h('input', { type: 'checkbox', id: emailId, role: 'switch' }), { checked: r.email !== false });
  const d1 = props(h('input', { type: 'checkbox', value: '1' }), { checked: legDays.has(1) });
  const d7 = props(h('input', { type: 'checkbox', value: '7' }), { checked: legDays.has(7) });
  const days = h('fieldset', { class: 'f-fieldset rm-days' },
    h('legend', {}, t('rm.legs')),
    h('label', { class: 'check' }, d1, h('span', {}, t('rm.day1'))),
    h('label', { class: 'check' }, d7, h('span', {}, t('rm.day7'))),
    h('small', { class: 'hint' }, t('rm.docs', { n: r.docDays || 30 })));
  const sync = () => { days.disabled = !email.checked; };
  email.addEventListener('change', sync);
  sync();
  const btn = h('button', { type: 'submit', class: 'btn pri' }, t('rm.save'));
  const form = h('form', { class: 'rm' },
    h('p', { class: 'mut' }, t('rm.intro')),
    h('label', { class: 'check f-switch', for: emailId }, email, h('span', {}, t('rm.email'))),
    days,
    h('div', { class: 'f-toolbar' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    const ld = [];
    if (d1.checked) ld.push(1);
    if (d7.checked) ld.push(7);
    const body = {
      name: me.name, lang: me.lang, currency: me.currency, homeIata: me.homeIata,
      reminders: { ...r, email: email.checked, legDays: ld, docDays: r.docDays || 30 },
    };
    try {
      await api('PUT', '/me', body);
      toast(t('rm.saved'), 'ok');
      if (refresh) await refresh();
    } catch (err) {
      toast(errMsg(err), 'error');
    }
    btn.disabled = false;
  });
  container.appendChild(form);
}
