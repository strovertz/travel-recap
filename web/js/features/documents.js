// Documents: trip tab + personal documents page (#/documents). Upload per contract:
// POST metadata -> uploadFile(upload, file) -> PUT { uploaded: true }.
import { h, clear } from '../core/dom.js';
import { api, uploadFile } from '../core/api.js';
import { t, addStrings, fmtDate } from '../core/i18n.js';
import { toast, confirmDialog } from '../core/ui.js';
import { me as getMe } from '../core/store.js';
import {
  todayISO, diffDays, fmtBytes, icon, iconBtn, modal, field, props, bar, errMsg,
} from './util.js';

export const KINDS = ['passport', 'visa', 'insurance', 'booking', 'ticket', 'other'];
export const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const MAX_DOC = 10 * 1024 * 1024;
export const MAX_USER = 200 * 1024 * 1024;
const EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

addStrings({
  en: {
    'doc.tab': 'Documents',
    'doc.page': 'My documents',
    'doc.pageHint': 'Passports, visas and insurance only you can see. Share copies with a trip from its Documents tab.',
    'doc.upload': 'Upload document',
    'doc.empty': 'No documents yet.',
    'doc.expired': 'Expired',
    'doc.expiresIn': 'Expires in {n} days',
    'doc.expiresToday': 'Expires today',
    'doc.expires': 'Expires {date}',
    'doc.private': 'Only me',
    'doc.shared': 'Trip members',
    'doc.incomplete': 'Upload incomplete',
    'doc.download': 'Download',
    'doc.delConfirm': 'Delete "{title}"? The file is removed for good.',
    'doc.storage': 'Storage',
    'doc.storageUse': '{used} of {max} used',
    'doc.f.file': 'File',
    'doc.f.fileHint': 'PDF, JPEG, PNG or WebP, up to 10 MB',
    'doc.f.title': 'Title',
    'doc.f.kind': 'Type',
    'doc.f.expires': 'Expiry date',
    'doc.f.expiresHint': 'Optional. You get a reminder 30 days before.',
    'doc.f.visibility': 'Who can see it',
    'doc.f.badType': 'Unsupported file type. Use PDF, JPEG, PNG or WebP.',
    'doc.f.tooBig': 'File is larger than 10 MB.',
    'doc.f.noSpace': 'Not enough storage left ({left} free).',
    'doc.f.pick': 'Choose a file.',
    'doc.step.create': 'Preparing…',
    'doc.step.upload': 'Uploading {size}…',
    'doc.step.finish': 'Finishing…',
    'doc.uploaded': 'Document uploaded',
    'doc.edit': 'Edit document',
    'doc.k.passport': 'Passport',
    'doc.k.visa': 'Visa',
    'doc.k.insurance': 'Insurance',
    'doc.k.booking': 'Booking',
    'doc.k.ticket': 'Ticket',
    'doc.k.other': 'Other',
    'doc.by': 'by {name}',
  },
  pt: {
    'doc.tab': 'Documentos',
    'doc.page': 'Meus documentos',
    'doc.pageHint': 'Passaportes, vistos e seguros que só você vê. Para compartilhar com a viagem, use a aba Documentos dela.',
    'doc.upload': 'Enviar documento',
    'doc.empty': 'Nenhum documento ainda.',
    'doc.expired': 'Vencido',
    'doc.expiresIn': 'Vence em {n} dias',
    'doc.expiresToday': 'Vence hoje',
    'doc.expires': 'Vence em {date}',
    'doc.private': 'Só eu',
    'doc.shared': 'Membros da viagem',
    'doc.incomplete': 'Envio incompleto',
    'doc.download': 'Baixar',
    'doc.delConfirm': 'Apagar "{title}"? O arquivo some de vez.',
    'doc.storage': 'Armazenamento',
    'doc.storageUse': '{used} de {max} usados',
    'doc.f.file': 'Arquivo',
    'doc.f.fileHint': 'PDF, JPEG, PNG ou WebP, até 10 MB',
    'doc.f.title': 'Título',
    'doc.f.kind': 'Tipo',
    'doc.f.expires': 'Validade',
    'doc.f.expiresHint': 'Opcional. Você recebe um lembrete 30 dias antes.',
    'doc.f.visibility': 'Quem pode ver',
    'doc.f.badType': 'Tipo de arquivo não aceito. Use PDF, JPEG, PNG ou WebP.',
    'doc.f.tooBig': 'O arquivo passa de 10 MB.',
    'doc.f.noSpace': 'Espaço insuficiente ({left} livres).',
    'doc.f.pick': 'Escolha um arquivo.',
    'doc.step.create': 'Preparando…',
    'doc.step.upload': 'Enviando {size}…',
    'doc.step.finish': 'Finalizando…',
    'doc.uploaded': 'Documento enviado',
    'doc.edit': 'Editar documento',
    'doc.k.passport': 'Passaporte',
    'doc.k.visa': 'Visto',
    'doc.k.insurance': 'Seguro',
    'doc.k.booking': 'Reserva',
    'doc.k.ticket': 'Passagem',
    'doc.k.other': 'Outro',
    'doc.by': 'por {name}',
  },
});

const kindLabel = (k) => t(`doc.k.${KINDS.includes(k) ? k : 'other'}`);

/** File type from MIME, falling back to extension (some platforms report ''). */
export function fileType(file) {
  if (TYPES.includes(file.type)) return file.type;
  const ext = (file.name || '').split('.').pop().toLowerCase();
  return file.type ? null : (EXT[ext] || null);
}

/** Validate a file client-side; returns an error message or ''. */
export function checkFile(file, storageBytes = 0) {
  if (!file) return t('doc.f.pick');
  if (!fileType(file)) return t('doc.f.badType');
  if (file.size > MAX_DOC) return t('doc.f.tooBig');
  if (storageBytes + file.size > MAX_USER) return t('doc.f.noSpace', { left: fmtBytes(Math.max(0, MAX_USER - storageBytes)) });
  return '';
}

function expiryBadge(expiresAt) {
  if (!expiresAt) return null;
  const n = diffDays(todayISO(), expiresAt);
  if (n < 0) return h('span', { class: 'f-badge f-badge-bad' }, t('doc.expired'));
  if (n === 0) return h('span', { class: 'f-badge f-badge-warn' }, t('doc.expiresToday'));
  if (n < 30) return h('span', { class: 'f-badge f-badge-warn' }, t('doc.expiresIn', { n }));
  return h('span', { class: 'mut doc-exp' }, t('doc.expires', { date: fmtDate(expiresAt, { day: 'numeric', month: 'short', year: 'numeric' }) }));
}

/** Base API path for a scope. */
function basePath(scope, tripId) {
  return scope === 'trip' ? `/trips/${encodeURIComponent(tripId)}/documents` : '/me/documents';
}

function uploadDialog({ scope, tripId, storageBytes }) {
  return modal({
    title: t('doc.upload'),
    submitLabel: t('doc.upload'),
    build(body, ctl) {
      const file = h('input', { type: 'file', required: '', accept: '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp' });
      const fileErr = h('p', { class: 'f-dlg-err', role: 'alert' });
      const title = h('input', { type: 'text', required: '', maxlength: '120' });
      const kind = h('select', {}, KINDS.map((k) => h('option', { value: k }, kindLabel(k))));
      kind.value = scope === 'trip' ? 'booking' : 'passport';
      const expires = h('input', { type: 'date' });
      let vis = null;
      if (scope === 'trip') {
        vis = h('select', {}, h('option', { value: 'trip' }, t('doc.shared')), h('option', { value: 'private' }, t('doc.private')));
      }
      const progress = h('div', { class: 'doc-progress', hidden: '' }, h('progress', { 'aria-label': t('doc.upload') }), h('span', { 'aria-live': 'polite' }));
      const step = progress.querySelector('span');
      file.addEventListener('change', () => {
        const f = file.files && file.files[0];
        const msg = f ? checkFile(f, storageBytes) : '';
        fileErr.textContent = msg;
        file.setCustomValidity(msg);
        ctl.setValid(!msg);
        if (f && !title.value.trim()) title.value = f.name.replace(/\.[^.]+$/, '').slice(0, 120);
      });
      body.append(
        field(t('doc.f.file'), file, t('doc.f.fileHint')), fileErr,
        field(t('doc.f.title'), title),
        h('div', { class: 'f-row' }, field(t('doc.f.kind'), kind), field(t('doc.f.expires'), expires)),
        h('small', { class: 'hint' }, t('doc.f.expiresHint')),
        vis ? field(t('doc.f.visibility'), vis) : null,
        progress);
      return {
        async onSubmit() {
          const f = file.files && file.files[0];
          const msg = checkFile(f, storageBytes);
          if (msg) { fileErr.textContent = msg; return undefined; }
          const contentType = fileType(f);
          const meta = { kind: kind.value, title: title.value.trim(), expiresAt: expires.value || null, contentType, size: f.size };
          if (vis) meta.visibility = vis.value;
          progress.hidden = false;
          for (const el of body.querySelectorAll('input,select')) el.disabled = true;
          step.textContent = t('doc.step.create');
          const base = basePath(scope, tripId);
          let created = null;
          try {
            created = await api('POST', base, meta);
            step.textContent = t('doc.step.upload', { size: fmtBytes(f.size) });
            await uploadFile(created.upload, f);
            step.textContent = t('doc.step.finish');
            const fin = { title: meta.title, kind: meta.kind, expiresAt: meta.expiresAt, uploaded: true };
            if (vis) fin.visibility = meta.visibility;
            return await api('PUT', `${base}/${encodeURIComponent(created.document.id)}`, fin);
          } catch (err) {
            // Best effort cleanup of the half-created record so it does not count against storage.
            if (created && created.document) api('DELETE', `${base}/${encodeURIComponent(created.document.id)}`).catch(() => {});
            progress.hidden = true;
            for (const el of body.querySelectorAll('input,select')) el.disabled = false;
            throw err;
          }
        },
      };
    },
  });
}

function editDialog({ scope, tripId, doc, canVisibility }) {
  return modal({
    title: t('doc.edit'),
    build(body) {
      const title = props(h('input', { type: 'text', required: '', maxlength: '120' }), { value: doc.title || '' });
      const kind = h('select', {}, KINDS.map((k) => h('option', { value: k }, kindLabel(k))));
      kind.value = KINDS.includes(doc.kind) ? doc.kind : 'other';
      const expires = props(h('input', { type: 'date' }), { value: doc.expiresAt || '' });
      let vis = null;
      if (scope === 'trip') {
        vis = h('select', {}, h('option', { value: 'trip' }, t('doc.shared')), h('option', { value: 'private' }, t('doc.private')));
        vis.value = doc.visibility || 'trip';
        vis.disabled = !canVisibility; // only the uploader may change who sees it
      }
      body.append(field(t('doc.f.title'), title),
        h('div', { class: 'f-row' }, field(t('doc.f.kind'), kind), field(t('doc.f.expires'), expires)),
        vis ? field(t('doc.f.visibility'), vis) : null);
      return {
        onSubmit() {
          const out = { title: title.value.trim(), kind: kind.value, expiresAt: expires.value || null };
          if (vis) out.visibility = vis.value;
          return api('PUT', `${basePath(scope, tripId)}/${encodeURIComponent(doc.id)}`, out);
        },
      };
    },
  });
}

async function download(scope, tripId, doc) {
  // Open the tab synchronously (keeps the user gesture, avoids popup blockers), then point it at the signed URL.
  let win = null;
  try { win = window.open('', '_blank'); } catch { win = null; }
  try {
    const res = await api('GET', `${basePath(scope, tripId)}/${encodeURIComponent(doc.id)}/download`);
    const url = res && res.url;
    if (!url) throw new Error(t('f.error'));
    if (win && !win.closed) {
      try { win.opener = null; } catch { /* ignore */ }
      win.location.href = url;
    } else {
      const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' });
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    return url;
  } catch (err) {
    if (win && !win.closed) win.close();
    toast(errMsg(err), 'error');
    return null;
  }
}

/**
 * Shared documents UI.
 * opts: { scope: 'trip'|'user', tripId, docs, canUpload, me, nameOf, isOwner(trip role owner), onChanged }
 */
export function docsList(container, opts) {
  const { scope, tripId, docs, me } = opts;
  const root = h('div', { class: 'doc' });
  container.appendChild(root);
  const mine = (d) => me && d.ownerSub === me.sub;
  const canManage = (d) => scope === 'user' || mine(d) || opts.isOwner;

  async function upload() {
    try {
      let storage = 0;
      try { storage = (await getMe({ refresh: true })).storageBytes || 0; } catch { storage = (me && me.storageBytes) || 0; }
      const res = await uploadDialog({ scope, tripId, storageBytes: storage });
      if (res) { toast(t('doc.uploaded'), 'ok'); await opts.onChanged(); }
    } catch (err) { toast(errMsg(err), 'error'); }
  }
  async function edit(doc) {
    try {
      const res = await editDialog({ scope, tripId, doc, canVisibility: scope === 'user' || mine(doc) });
      if (res) { toast(t('f.saved'), 'ok'); await opts.onChanged(); }
    } catch (err) { toast(errMsg(err), 'error'); }
  }
  async function del(doc) {
    if (!(await confirmDialog(t('doc.delConfirm', { title: doc.title || '' })))) return;
    try {
      await api('DELETE', `${basePath(scope, tripId)}/${encodeURIComponent(doc.id)}`);
      toast(t('f.deleted'), 'ok');
      await opts.onChanged();
    } catch (err) { toast(errMsg(err), 'error'); }
  }

  if (opts.canUpload) {
    root.appendChild(h('div', { class: 'f-toolbar' },
      h('button', { type: 'button', class: 'btn pri doc-upload', onclick: upload }, icon('plus'), t('doc.upload'))));
  }
  const list = (docs || []).slice().sort((a, b) => {
    const ea = a.expiresAt || '9999';
    const eb = b.expiresAt || '9999';
    return ea < eb ? -1 : ea > eb ? 1 : String(a.title).localeCompare(String(b.title));
  });
  if (!list.length) {
    root.appendChild(h('p', { class: 'f-empty' }, t('doc.empty')));
    return root;
  }
  root.appendChild(h('ul', { class: 'doc-list' }, list.map((d) => {
    const meta = [kindLabel(d.kind), d.size ? fmtBytes(d.size) : ''];
    if (scope === 'trip' && opts.nameOf && !mine(d)) meta.push(t('doc.by', { name: opts.nameOf(d.ownerSub) }));
    return h('li', { class: `doc-item ${d.uploaded === false ? 'is-incomplete' : ''}` },
      h('span', { class: `doc-kind doc-kind-${KINDS.includes(d.kind) ? d.kind : 'other'}` }, icon(KINDS.includes(d.kind) ? d.kind : 'other')),
      h('div', { class: 'doc-main' },
        h('strong', { class: 'doc-title' }, d.title || '—'),
        h('span', { class: 'mut doc-meta' }, meta.filter(Boolean).join(' · ')),
        h('span', { class: 'doc-badges' },
          expiryBadge(d.expiresAt),
          scope === 'trip' ? h('span', { class: `f-badge ${d.visibility === 'private' ? '' : 'f-badge-soft'}` },
            icon(d.visibility === 'private' ? 'lock' : 'users', 'f-ic f-ic-sm'), t(d.visibility === 'private' ? 'doc.private' : 'doc.shared')) : null,
          d.uploaded === false ? h('span', { class: 'f-badge f-badge-warn' }, t('doc.incomplete')) : null)),
      h('div', { class: 'doc-actions' },
        d.uploaded !== false ? iconBtn('download', `${t('doc.download')}: ${d.title || ''}`, () => download(scope, tripId, d), 'doc-dl') : null,
        canManage(d) ? iconBtn('edit', `${t('f.edit')}: ${d.title || ''}`, () => edit(d)) : null,
        canManage(d) ? iconBtn('trash', `${t('f.delete')}: ${d.title || ''}`, () => del(d)) : null));
  })));
  return root;
}

export function renderTripDocuments(container, ctx) {
  clear(container);
  const root = h('div', { class: 'f-tab' });
  container.appendChild(root);
  const names = new Map((ctx.bundle.members || []).map((m) => [m.sub, m.name || m.email]));
  docsList(root, {
    scope: 'trip',
    tripId: ctx.trip.id,
    docs: ctx.bundle.documents || [],
    canUpload: ctx.canEdit,
    isOwner: ctx.role === 'owner',
    me: ctx.me,
    nameOf: (s) => names.get(s) || t('f.formerMember'),
    onChanged: () => ctx.refresh(),
  });
}

/** #/documents page: personal documents + storage usage. */
export async function renderMyDocuments(container) {
  clear(container);
  const page = h('div', { class: 'f-page doc-page' },
    h('h1', { class: 'f-page-title' }, t('doc.page')),
    h('p', { class: 'mut' }, t('doc.pageHint')));
  const body = h('div', { class: 'doc-page-body', 'aria-busy': 'true' });
  page.appendChild(body);
  container.appendChild(page);
  async function load() {
    body.setAttribute('aria-busy', 'true');
    try {
      const [profile, docs] = await Promise.all([getMe({ refresh: true }), api('GET', '/me/documents')]);
      clear(body);
      const used = profile.storageBytes || 0;
      body.appendChild(h('div', { class: 'doc-storage' },
        h('div', { class: 'doc-storage-head' },
          h('span', {}, t('doc.storage')),
          h('span', { class: 'mut' }, t('doc.storageUse', { used: fmtBytes(used), max: fmtBytes(MAX_USER) }))),
        bar(used, MAX_USER, t('doc.storage'), used / MAX_USER > 0.9 ? 'is-warn' : '')));
      docsList(body, { scope: 'user', docs: docs || [], canUpload: true, me: profile, onChanged: load });
    } catch (err) {
      clear(body);
      body.appendChild(h('p', { class: 'f-dlg-err', role: 'alert' }, errMsg(err)));
    }
    body.removeAttribute('aria-busy');
  }
  await load();
}
