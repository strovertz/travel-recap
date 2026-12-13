// PWA: service worker registration, update prompt and install button.
import { h } from '../core/dom.js';
import { t, addStrings } from '../core/i18n.js';
import { onLogout } from '../core/auth.js';
import { icon, iconBtn } from './util.js';

addStrings({
  en: {
    'pwa.update': 'A new version is available.',
    'pwa.reload': 'Reload',
    'pwa.install': 'Install app',
    'pwa.dismiss': 'Dismiss',
  },
  pt: {
    'pwa.update': 'Tem uma versão nova disponível.',
    'pwa.reload': 'Recarregar',
    'pwa.install': 'Instalar app',
    'pwa.dismiss': 'Dispensar',
  },
});

const DISMISS_KEY = 'travel.installDismissed';

function secureEnough() {
  const host = location.hostname;
  return location.protocol === 'https:' || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

function bannerHost() {
  let host = document.getElementById('f-pwa');
  if (!host) {
    host = h('div', { id: 'f-pwa', class: 'f-pwa', role: 'region', 'aria-label': 'App' });
    document.body.appendChild(host);
  }
  return host;
}

let updateShown = false;
function showUpdate(worker) {
  if (updateShown) return;
  updateShown = true;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  const bar = h('div', { class: 'f-pwa-bar', role: 'status' },
    h('span', {}, t('pwa.update')),
    h('button', {
      type: 'button', class: 'btn pri',
      onclick: () => {
        bar.querySelector('button').disabled = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
        // Fallback if controllerchange never fires (e.g. worker already active).
        setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 3000);
      },
    }, t('pwa.reload')),
    iconBtn('x', t('pwa.dismiss'), () => { bar.remove(); updateShown = false; }));
  bannerHost().appendChild(bar);
}

function trackInstalling(reg) {
  const w = reg.installing;
  if (!w) return;
  w.addEventListener('statechange', () => {
    if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
  });
}

function initInstall() {
  let deferred = null;
  let btnBar = null;
  const remove = () => { if (btnBar) { btnBar.remove(); btnBar = null; } };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    try { if (localStorage.getItem(DISMISS_KEY)) return; } catch { /* storage blocked */ }
    if (btnBar) return;
    btnBar = h('div', { class: 'f-pwa-bar f-pwa-install' },
      h('button', {
        type: 'button', class: 'btn pri',
        onclick: async () => {
          if (!deferred) return;
          const ev = deferred;
          deferred = null;
          remove();
          try { ev.prompt(); await ev.userChoice; } catch { /* ignored */ }
        },
      }, icon('install'), t('pwa.install')),
      iconBtn('x', t('pwa.dismiss'), () => {
        try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
        remove();
      }));
    bannerHost().appendChild(btnBar);
  });
  window.addEventListener('appinstalled', () => { deferred = null; remove(); });
}

export function initPWA() {
  initInstall();
  // Signing out drops cached API responses so the next person on this device can't read them offline.
  onLogout(() => {
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (c) c.postMessage({ type: 'CLEAR_API_CACHE' });
  });
  if (!('serviceWorker' in navigator) || !secureEnough()) return Promise.resolve(null);
  const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
    if (!reg) return null;
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    trackInstalling(reg);
    reg.addEventListener('updatefound', () => trackInstalling(reg));
    // Check for updates when the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
    return reg;
  }).catch((err) => {
    console.warn('[pwa] service worker registration failed', err);
    return null;
  });
  if (document.readyState === 'complete') return register();
  return new Promise((resolve) => window.addEventListener('load', () => resolve(register()), { once: true }));
}
