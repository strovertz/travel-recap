// Trip tab: members (order 80) — roles, invites, leave.
import { h, icon } from '../core/dom.js';
import { t, addStrings, fmtDate } from '../core/i18n.js';
import { api } from '../core/api.js';
import { registerTripTab, navigate } from '../core/router.js';
import { openForm, openDialog, confirmDialog, toastError, toast, copyText } from '../core/ui.js';
import { sectionHead, avatar, roleBadge } from './common.js';

addStrings({
  en: {
    'mb.title': 'People', 'mb.invite': 'Invite', 'mb.inviteTitle': 'Invite to {name}', 'mb.role': 'Role',
    'mb.roleHint': 'Editors can add and change items. Viewers can read and edit their own tickets.',
    'mb.email': 'Email (optional)', 'mb.emailHint': 'If set, we email the invite link. Otherwise just share the link.',
    'mb.create': 'Create invite link', 'mb.linkTitle': 'Invite link', 'mb.linkLead': 'Anyone with this link can join as {role} within 7 days (until {date}). It works once.',
    'mb.emailed': 'We also emailed it to {email}.', 'mb.shareText': 'Join my trip “{name}” on travel', 'mb.you': 'you',
    'mb.changeRole': 'Change role', 'mb.changeRoleOf': 'Change role of {name}', 'mb.remove': 'Remove', 'mb.removeOf': 'Remove {name}',
    'mb.removeConfirm': 'Remove {name} from this trip?', 'mb.leave': 'Leave trip', 'mb.leaveConfirm': 'Leave “{name}”? You’ll lose access unless invited again.',
    'mb.left': 'You left the trip', 'mb.joined': 'joined {date}', 'mb.roleSaved': 'Role updated', 'mb.removed': 'Removed',
    'mb.lastOwner': 'Make someone else owner before leaving.', 'mb.max': 'Trips can have up to 20 people.',
  },
  pt: {
    'mb.title': 'Pessoas', 'mb.invite': 'Convidar', 'mb.inviteTitle': 'Convidar para {name}', 'mb.role': 'Papel',
    'mb.roleHint': 'Editores adicionam e alteram itens. Leitores veem tudo e editam só as próprias passagens.',
    'mb.email': 'E-mail (opcional)', 'mb.emailHint': 'Se preencher, enviamos o link por e-mail. Senão, é só compartilhar o link.',
    'mb.create': 'Criar link de convite', 'mb.linkTitle': 'Link de convite', 'mb.linkLead': 'Quem tiver este link entra como {role} em até 7 dias (até {date}). Vale uma vez.',
    'mb.emailed': 'Também enviamos para {email}.', 'mb.shareText': 'Entre na minha viagem “{name}” no travel', 'mb.you': 'você',
    'mb.changeRole': 'Mudar papel', 'mb.changeRoleOf': 'Mudar papel de {name}', 'mb.remove': 'Remover', 'mb.removeOf': 'Remover {name}',
    'mb.removeConfirm': 'Remover {name} desta viagem?', 'mb.leave': 'Sair da viagem', 'mb.leaveConfirm': 'Sair de “{name}”? Você perde o acesso, a menos que seja convidado de novo.',
    'mb.left': 'Você saiu da viagem', 'mb.joined': 'entrou em {date}', 'mb.roleSaved': 'Papel atualizado', 'mb.removed': 'Removido',
    'mb.lastOwner': 'Torne outra pessoa dona antes de sair.', 'mb.max': 'Viagens têm até 20 pessoas.',
  },
});

const ROLES = ['owner', 'editor', 'viewer'];
const tripPath = (ctx) => `/trips/${encodeURIComponent(ctx.trip.id)}`;

export function showInviteLink(trip, inv) {
  const url = inv.url || `${location.origin}/#/invite/${inv.token}`;
  return openDialog({
    title: t('mb.linkTitle'),
    build: (dlg, close) => {
      const input = h('input', { type: 'text', readonly: true, value: url, class: 'linkbox', 'aria-label': t('mb.linkTitle'), onfocus: (e) => e.target.select() });
      return h('div', { class: 'dlg-body' },
        h('p', {}, t('mb.linkLead', { role: t(`role.${inv.role}`).toLowerCase(), date: fmtDate(String(inv.expiresAt || '').slice(0, 10)) })),
        inv.email ? h('p', { class: 'mut small' }, t('mb.emailed', { email: inv.email })) : null,
        input,
        h('div', { class: 'dlg-actions' },
          h('span', { class: 'grow' }),
          navigator.share ? h('button', { type: 'button', class: 'btn', onclick: () => navigator.share({ title: trip.name, text: t('mb.shareText', { name: trip.name }), url }).catch(() => {}) }, icon('share', 18), t('common.share')) : null,
          h('button', { type: 'button', class: 'btn pri', autofocus: true, onclick: () => copyText(url) }, icon('copy', 18), t('common.copy'))));
    },
  });
}

async function invite(ctx) {
  if ((ctx.bundle.members || []).length >= 20) { toast(t('mb.max'), 'error'); return; }
  const v = await openForm({
    title: t('mb.inviteTitle', { name: ctx.trip.name }),
    fields: [
      { name: 'role', label: t('mb.role'), type: 'select', required: true, hint: t('mb.roleHint'), options: ['editor', 'viewer'].map((r) => ({ value: r, label: t(`role.${r}`) })) },
      { name: 'email', label: t('mb.email'), type: 'email', maxlength: 254, hint: t('mb.emailHint'), autocomplete: 'email' },
    ],
    values: { role: 'editor' },
    submitLabel: t('mb.create'),
  });
  if (!v) return;
  try {
    const body = { role: v.role };
    if (v.email) body.email = v.email;
    const inv = await api('POST', `${tripPath(ctx)}/invites`, body);
    await showInviteLink(ctx.trip, { ...inv, email: inv.email ?? v.email ?? null });
  } catch (e) { toastError(e); }
}

async function changeRole(ctx, m) {
  const v = await openForm({
    title: t('mb.changeRoleOf', { name: m.name || m.email }),
    fields: [{ name: 'role', label: t('mb.role'), type: 'select', required: true, options: ROLES.map((r) => ({ value: r, label: t(`role.${r}`) })) }],
    values: { role: m.role },
  });
  if (!v || v.role === m.role) return;
  try { await api('PUT', `${tripPath(ctx)}/members/${encodeURIComponent(m.sub)}`, { role: v.role }); toast(t('mb.roleSaved'), 'ok'); await ctx.refresh(); }
  catch (e) { toastError(e); }
}

async function remove(ctx, m) {
  if (!(await confirmDialog(t('mb.removeConfirm', { name: m.name || m.email }), { okLabel: t('mb.remove') }))) return;
  try { await api('DELETE', `${tripPath(ctx)}/members/${encodeURIComponent(m.sub)}`); toast(t('mb.removed'), 'ok'); await ctx.refresh(); }
  catch (e) { toastError(e); }
}

async function leave(ctx) {
  const owners = (ctx.bundle.members || []).filter((m) => m.role === 'owner');
  if (ctx.role === 'owner' && owners.length <= 1 && (ctx.bundle.members || []).length > 1) { toast(t('mb.lastOwner'), 'error'); return; }
  if (!(await confirmDialog(t('mb.leaveConfirm', { name: ctx.trip.name }), { okLabel: t('mb.leave') }))) return;
  try {
    await api('DELETE', `${tripPath(ctx)}/members/${encodeURIComponent(ctx.me.sub)}`);
    toast(t('mb.left'), 'ok');
    navigate('#/');
  } catch (e) { toastError(e); }
}

function render(el, ctx) {
  const members = (ctx.bundle.members || []).slice().sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || String(a.name).localeCompare(String(b.name)));
  const isOwner = ctx.role === 'owner';
  el.append(sectionHead(t('mb.title'),
    isOwner ? h('button', { type: 'button', class: 'btn pri', onclick: () => invite(ctx) }, icon('plus', 18), t('mb.invite')) : null));
  el.append(h('ul', { class: 'member-list' }, members.map((m) => {
    const self = m.sub === ctx.me?.sub;
    const nm = m.name || m.email || m.sub;
    return h('li', { class: 'card member' },
      avatar(nm),
      h('div', { class: 'mb-info' },
        h('b', {}, nm, self ? h('span', { class: 'mut' }, ` (${t('mb.you')})`) : null),
        h('small', { class: 'mut' }, [m.email, m.joinedAt ? t('mb.joined', { date: fmtDate(String(m.joinedAt).slice(0, 10)) }) : null].filter(Boolean).join(' · '))),
      roleBadge(m.role),
      isOwner && !self ? h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('mb.changeRoleOf', { name: nm }), title: t('mb.changeRole'), onclick: () => changeRole(ctx, m) }, icon('edit', 18)),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('mb.removeOf', { name: nm }), title: t('mb.remove'), onclick: () => remove(ctx, m) }, icon('trash', 18))) : null);
  })));
  el.append(h('div', { class: 'leave-row' },
    h('button', { type: 'button', class: 'btn danger ghost', onclick: () => leave(ctx) }, icon('logout', 18), t('mb.leave'))));
}

registerTripTab({ id: 'members', label: { en: 'People', pt: 'Pessoas' }, order: 80, render });
