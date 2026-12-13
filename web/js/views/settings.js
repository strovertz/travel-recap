// #/settings — profile, appearance, registered sections (features), data export, account.
import { h, clear, icon } from '../core/dom.js';
import { t, addStrings, lang, setLang, pick, fmtNumber } from '../core/i18n.js';
import { api } from '../core/api.js';
import { settingsSections } from '../core/router.js';
import { logout } from '../core/auth.js';
import { clearAll } from '../core/store.js';
import { openForm, toast, toastError, busy } from '../core/ui.js';
import { CURRENCIES, todayIso } from './common.js';
import { setTheme } from './shell.js';

addStrings({
  en: {
    'set.title': 'Settings', 'set.profile': 'Profile', 'set.name': 'Display name', 'set.email': 'Email', 'set.lang': 'Language',
    'set.currency': 'Default currency', 'set.homeIata': 'Home airport', 'set.homeIataHint': '3-letter IATA code, e.g. GRU',
    'set.saveProfile': 'Save profile', 'set.saved': 'Profile saved', 'set.appearance': 'Appearance', 'set.theme': 'Theme',
    'set.theme.system': 'System', 'set.theme.light': 'Light', 'set.theme.dark': 'Dark',
    'set.data': 'Your data', 'set.export': 'Export my data (JSON)', 'set.exportHint': 'Profile, every trip you’re in and your document list. Files themselves aren’t included.',
    'set.storage': 'Storage used: {used}', 'set.exported': 'Export downloaded',
    'set.account': 'Account', 'set.logout': 'Sign out', 'set.delete': 'Delete account',
    'set.deleteHint': 'Leaves all trips (trips where you’re the only member are deleted with their files), deletes your documents and your account. This can’t be undone.',
    'set.deleteTitle': 'Delete account', 'set.deleteType': 'Type {word} to confirm', 'set.deleteWord': 'DELETE', 'set.deleteMismatch': 'Type {word} exactly.',
    'set.deleted': 'Account deleted', 'set.deleteBtn': 'Delete forever',
    'lang.en': 'English', 'lang.pt': 'Português',
  },
  pt: {
    'set.title': 'Ajustes', 'set.profile': 'Perfil', 'set.name': 'Nome de exibição', 'set.email': 'E-mail', 'set.lang': 'Idioma',
    'set.currency': 'Moeda padrão', 'set.homeIata': 'Aeroporto de casa', 'set.homeIataHint': 'Código IATA de 3 letras, ex.: GRU',
    'set.saveProfile': 'Salvar perfil', 'set.saved': 'Perfil salvo', 'set.appearance': 'Aparência', 'set.theme': 'Tema',
    'set.theme.system': 'Sistema', 'set.theme.light': 'Claro', 'set.theme.dark': 'Escuro',
    'set.data': 'Seus dados', 'set.export': 'Exportar meus dados (JSON)', 'set.exportHint': 'Perfil, todas as viagens de que você participa e a lista de documentos. Os arquivos em si não vão junto.',
    'set.storage': 'Armazenamento usado: {used}', 'set.exported': 'Exportação baixada',
    'set.account': 'Conta', 'set.logout': 'Sair', 'set.delete': 'Apagar conta',
    'set.deleteHint': 'Sai de todas as viagens (as que só têm você são apagadas com os arquivos), apaga seus documentos e sua conta. Não dá para desfazer.',
    'set.deleteTitle': 'Apagar conta', 'set.deleteType': 'Digite {word} para confirmar', 'set.deleteWord': 'APAGAR', 'set.deleteMismatch': 'Digite {word} exatamente.',
    'set.deleted': 'Conta apagada', 'set.deleteBtn': 'Apagar para sempre',
    'lang.en': 'English', 'lang.pt': 'Português',
  },
});

function fmtBytes(n = 0) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${fmtNumber(n / 1024, { maximumFractionDigits: 1 })} KB`;
  return `${fmtNumber(n / 1048576, { maximumFractionDigits: 1 })} MB`;
}

let uid = 0;
function field(label, control, hint) {
  const id = control.id || (control.id = `s${++uid}`);
  const hintEl = hint ? h('small', { class: 'hint', id: `${id}-h` }, hint) : null;
  if (hintEl) control.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hintEl);
}

function profileSection(me, refresh) {
  const name = h('input', { name: 'name', required: true, maxlength: 120, value: me.name || '', autocomplete: 'name' });
  const email = h('input', { name: 'email', type: 'email', readonly: true, value: me.email || '' });
  const lng = h('select', { name: 'lang' }, ['en', 'pt'].map((l) => h('option', { value: l }, t(`lang.${l}`))));
  lng.value = me.lang || lang();
  const cur = h('input', { name: 'currency', maxlength: 3, pattern: '[A-Za-z]{3}', value: me.currency || '', list: 'set-cur', autocomplete: 'off' });
  const iata = h('input', { name: 'homeIata', maxlength: 3, pattern: '[A-Za-z]{3}', value: me.homeIata || '', autocomplete: 'off', class: 'upper' });
  const save = h('button', { type: 'submit', class: 'btn pri' }, t('set.saveProfile'));
  const form = h('form', { class: 'form', onsubmit: (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    busy(save, async () => {
      await api('PUT', '/me', {
        name: name.value.trim(), lang: lng.value, currency: cur.value.trim().toUpperCase(),
        homeIata: iata.value.trim().toUpperCase(), reminders: me.reminders || { email: true, legDays: [1, 7], docDays: 30 },
      });
      if (lng.value !== lang()) setLang(lng.value); // re-renders the page
      else await refresh();
      toast(t('set.saved'), 'ok');
    });
  } },
  h('div', { class: 'grid-fields' },
    field(t('set.name'), name), field(t('set.email'), email), field(t('set.lang'), lng),
    field(t('set.currency'), cur), h('datalist', { id: 'set-cur' }, CURRENCIES.map((c) => h('option', { value: c }))),
    field(t('set.homeIata'), iata, t('set.homeIataHint'))),
  h('div', { class: 'dlg-actions' }, h('span', { class: 'grow' }), save));
  return card('set-profile', t('set.profile'), form);
}

function card(id, title, ...body) {
  return h('section', { class: 'card set-card', 'aria-labelledby': `${id}-h`, id },
    h('h2', { id: `${id}-h` }, title), ...body);
}

function appearanceSection() {
  const cur = localStorage.getItem('travel.theme') || 'system';
  const radios = ['system', 'light', 'dark'].map((v) => h('label', { class: 'seg-opt' },
    h('input', { type: 'radio', name: 'theme', value: v, checked: cur === v, onchange: () => setTheme(v) }), h('span', {}, t(`set.theme.${v}`))));
  const langs = ['en', 'pt'].map((l) => h('label', { class: 'seg-opt' },
    h('input', { type: 'radio', name: 'uilang', value: l, checked: lang() === l, onchange: () => setLang(l) }), h('span', {}, t(`lang.${l}`))));
  const sync = () => {
    if (!radios[0].isConnected) { removeEventListener('travel:theme', sync); return; }
    const now = localStorage.getItem('travel.theme') || 'system';
    for (const r of radios) r.querySelector('input').checked = r.querySelector('input').value === now;
  };
  addEventListener('travel:theme', sync);
  return card('set-appearance', t('set.appearance'),
    h('fieldset', { class: 'seg' }, h('legend', {}, t('set.theme')), radios),
    h('fieldset', { class: 'seg' }, h('legend', {}, t('set.lang')), langs));
}

async function exportData(btn) {
  await busy(btn, async () => {
    const data = await api('GET', '/me/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `travel-export-${todayIso()}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(t('set.exported'), 'ok');
  });
}

async function deleteAccount() {
  const word = t('set.deleteWord');
  const v = await openForm({
    title: t('set.deleteTitle'),
    extra: h('p', { class: 'warn' }, t('set.deleteHint')),
    fields: [{ name: 'confirm', label: t('set.deleteType', { word }), type: 'text', required: true, autocomplete: 'off' }],
    submitLabel: t('set.deleteBtn'),
    validate: (x) => (x.confirm !== word ? t('set.deleteMismatch', { word }) : null),
  });
  if (!v) return;
  try {
    await api('DELETE', '/me');
    clearAll();
    toast(t('set.deleted'), 'ok');
    logout();
  } catch (e) { toastError(e); }
}

export function renderSettings(container, { me, refresh }) {
  document.title = `${t('set.title')} · travel`;
  container.append(h('div', { class: 'page-head' }, h('h1', {}, t('set.title'))));
  const grid = h('div', { class: 'settings' });
  container.append(grid);
  grid.append(profileSection(me, refresh), appearanceSection());

  for (const s of settingsSections()) {
    const body = h('div');
    grid.append(card(`set-x-${s.id}`, pick(s.label), body));
    try {
      const r = s.render(body, { me, refresh });
      if (r && typeof r.catch === 'function') r.catch((e) => console.error(e));
    } catch (e) { console.error(e); }
  }

  const exp = h('button', { type: 'button', class: 'btn', onclick: () => exportData(exp) }, icon('ext', 18), t('set.export'));
  grid.append(card('set-data', t('set.data'),
    h('p', { class: 'mut small' }, t('set.exportHint')), exp,
    me.storageBytes != null ? h('p', { class: 'mut small' }, t('set.storage', { used: fmtBytes(me.storageBytes) })) : null));

  grid.append(card('set-account', t('set.account'),
    h('div', { class: 'acct-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => logout() }, icon('logout', 18), t('set.logout')),
      h('button', { type: 'button', class: 'btn danger ghost', onclick: deleteAccount }, icon('trash', 18), t('set.delete'))),
    h('p', { class: 'mut small' }, t('set.deleteHint'))));
}

export { clear };
