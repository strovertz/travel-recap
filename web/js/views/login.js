// Sign-in screen. cognito: one button to the Hosted UI. dev: pick a dev user or type one.
import { h, icon, brandMark } from '../core/dom.js';
import { t, addStrings } from '../core/i18n.js';
import { mode, login, devLogin } from '../core/auth.js';
import { avatar } from './common.js';

addStrings({
  en: {
    'login.title': 'Plan trips together', 'login.lead': 'Legs, tickets, stays and who sleeps where — shared with everyone on the trip.',
    'login.signin': 'Sign in', 'login.devTitle': 'Developer sign-in', 'login.devLead': 'Local dev mode: choose a test user. No password involved.',
    'login.custom': 'Custom user', 'login.sub': 'User id (sub)', 'login.email': 'Email', 'login.name': 'Name', 'login.as': 'Continue',
    'login.inviteNote': 'Sign in to accept your invite.',
  },
  pt: {
    'login.title': 'Planeje viagens em grupo', 'login.lead': 'Trechos, passagens, hospedagens e quem dorme onde — compartilhado com todo mundo da viagem.',
    'login.signin': 'Entrar', 'login.devTitle': 'Entrada de desenvolvedor', 'login.devLead': 'Modo dev local: escolha um usuário de teste. Sem senha.',
    'login.custom': 'Usuário personalizado', 'login.sub': 'Id do usuário (sub)', 'login.email': 'E-mail', 'login.name': 'Nome', 'login.as': 'Continuar',
    'login.inviteNote': 'Entre para aceitar o convite.',
  },
});

export const DEV_USERS = [
  { sub: 'u1', email: 'ana@example.com', name: 'Ana' },
  { sub: 'u2', email: 'bruno@example.com', name: 'Bruno' },
  { sub: 'u3', email: 'carla@example.com', name: 'Carla' },
];

export function renderLogin(container, { returnHash, invite } = {}) {
  const hero = h('div', { class: 'login-hero' },
    h('div', { class: 'login-mark' }, brandMark(56)),
    h('h1', {}, t('login.title')),
    h('p', { class: 'lead' }, t('login.lead')),
    invite ? h('p', { class: 'note' }, t('login.inviteNote')) : null);

  if (mode() !== 'dev') {
    container.append(h('section', { class: 'login' }, hero,
      h('button', { type: 'button', class: 'btn pri lg', onclick: () => login(returnHash) }, t('login.signin'))));
    return;
  }

  const sub = h('input', { id: 'dl-sub', name: 'sub', required: true, pattern: '[A-Za-z0-9_\\-]{1,64}', maxlength: 64, autocomplete: 'off' });
  const email = h('input', { id: 'dl-email', name: 'email', type: 'email', required: true, maxlength: 120, autocomplete: 'off' });
  const name = h('input', { id: 'dl-name', name: 'name', required: true, maxlength: 120, autocomplete: 'off' });

  container.append(h('section', { class: 'login' }, hero,
    h('div', { class: 'card login-card' },
      h('h2', {}, t('login.devTitle')),
      h('p', { class: 'mut small' }, t('login.devLead')),
      h('ul', { class: 'devusers' }, DEV_USERS.map((u) => h('li', {},
        h('button', { type: 'button', class: 'devuser', dataset: { sub: u.sub }, onclick: () => devLogin(u) },
          avatar(u.name), h('span', {}, h('b', {}, u.name), h('small', {}, `${u.sub} · ${u.email}`)))))),
      h('details', { class: 'custom' },
        h('summary', {}, t('login.custom')),
        h('form', { class: 'form', onsubmit: (e) => {
          e.preventDefault();
          if (!e.target.reportValidity()) return;
          devLogin({ sub: sub.value.trim(), email: email.value.trim(), name: name.value.trim() });
        } },
        h('div', { class: 'grid-fields' },
          h('div', { class: 'field' }, h('label', { for: 'dl-sub' }, t('login.sub')), sub),
          h('div', { class: 'field' }, h('label', { for: 'dl-email' }, t('login.email')), email),
          h('div', { class: 'field wide' }, h('label', { for: 'dl-name' }, t('login.name')), name)),
        h('div', { class: 'dlg-actions' }, h('button', { type: 'submit', class: 'btn pri' }, icon('user', 18), t('login.as'))))))));
}
