// #/invite/:token — shows the invite and accepts it.
import { h, clear, icon } from '../core/dom.js';
import { t, addStrings } from '../core/i18n.js';
import { api } from '../core/api.js';
import { navigate } from '../core/router.js';
import { spinner, errorBox, toast, busy } from '../core/ui.js';

addStrings({
  en: {
    'inv.title': 'Trip invite', 'inv.lead': '{who} invited you to join “{trip}” as {role}.', 'inv.leadNoWho': 'You’re invited to join “{trip}” as {role}.',
    'inv.accept': 'Join trip', 'inv.decline': 'Not now', 'inv.joined': 'You joined the trip', 'inv.invalid': 'This invite is invalid, expired or was already used. Ask for a new link.',
  },
  pt: {
    'inv.title': 'Convite de viagem', 'inv.lead': '{who} convidou você para “{trip}” como {role}.', 'inv.leadNoWho': 'Você foi convidado para “{trip}” como {role}.',
    'inv.accept': 'Entrar na viagem', 'inv.decline': 'Agora não', 'inv.joined': 'Você entrou na viagem', 'inv.invalid': 'Este convite é inválido, expirou ou já foi usado. Peça um novo link.',
  },
});

export function renderInvite(container, { params }) {
  const token = params.token;
  const box = h('section', { class: 'card invite' }, spinner());
  container.append(h('div', { class: 'page-head' }, h('h1', {}, t('inv.title'))), box);
  (async () => {
    let info;
    try { info = await api('GET', `/invites/${encodeURIComponent(token)}`); }
    catch (e) {
      clear(box).append(e.status === 404 || e.status === 410 ? h('p', { role: 'alert' }, t('inv.invalid')) : errorBox(e, () => navigate(location.hash)),
        h('a', { class: 'btn', href: '#/' }, t('nav.trips')));
      return;
    }
    const role = t(`role.${info.role}`).toLowerCase();
    const who = typeof info.invitedBy === 'string' ? info.invitedBy : info.invitedBy?.name || info.invitedBy?.email;
    const accept = h('button', { type: 'button', class: 'btn pri lg', onclick: () => busy(accept, async () => {
      const r = await api('POST', `/invites/${encodeURIComponent(token)}/accept`);
      toast(t('inv.joined'), 'ok');
      navigate(`#/trips/${encodeURIComponent(r.tripId)}`);
    }) }, icon('plus', 18), t('inv.accept'));
    clear(box).append(
      h('h2', {}, info.tripName),
      h('p', { class: 'lead' }, who ? t('inv.lead', { who, trip: info.tripName, role }) : t('inv.leadNoWho', { trip: info.tripName, role })),
      h('div', { class: 'dlg-actions' }, h('a', { class: 'btn', href: '#/' }, t('inv.decline')), accept));
    accept.focus();
  })();
}
