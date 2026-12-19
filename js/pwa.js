/* ==========================================================================
   Stockwise — js/pwa.js
   Installable app: service worker registration, install button, update banner, offline notices.
   ========================================================================== */
import { $ } from './utils.js';
import { state } from './state.js';
import { toast } from './ui.js';

/* ------------------------------------------------------------------------
   Installable app (PWA): service worker, install button, updates, offline
   ------------------------------------------------------------------------ */
const pwa = {
  installPrompt: null,  // saved 'beforeinstallprompt' event (Chrome/Edge/Android)
  updateRequested: false, // set when the user clicks "Reload" on the update banner
  reloading: false,
};

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS

function setInstallButton(visible) {
  const btn = $('btn-install');
  if (btn) btn.classList.toggle('hidden', !visible || isStandalone());
}

/** Ask the browser not to clear our data when the device is low on space. */
async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch { /* not supported — nothing to do */ }
}

function showUpdateBanner(worker) {
  const banner = $('update-banner');
  const btn = $('btn-update-reload');
  if (!banner || !btn) return;
  banner.classList.remove('hidden');
  btn.onclick = () => {
    if (state.cart.length && !window.confirm('Reloading will clear the active sale. Continue?')) return;
    btn.disabled = true;
    pwa.updateRequested = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  };
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) {
    console.info('Stockwise: open the app over https:// (or http://localhost) to enable install + offline mode.');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('sw.js');

    // An update was downloaded while the app was closed
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(reg.waiting);

    // An update arrives while the app is open
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(worker);
        }
      });
    });

    // The new version took over after the user asked for it: reload once.
    // (On the very first visit the worker also takes control; no reload then.)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!pwa.updateRequested || pwa.reloading) return;
      pwa.reloading = true;
      window.location.reload();
    });

    // Check for updates when the app comes back to the foreground
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {});
    });
  } catch (err) {
    console.warn('Stockwise: service worker registration failed', err);
  }
}

export function bindPwa() {
  const btn = $('btn-install');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();          // show our own button instead of the mini-bar
    pwa.installPrompt = e;
    setInstallButton(true);
  });

  window.addEventListener('appinstalled', () => {
    pwa.installPrompt = null;
    setInstallButton(false);
    requestPersistentStorage();
    toast('Stockwise installed. Open it from your home screen or desktop.', 'success', 5000);
  });

  // iPhone/iPad Safari never fires beforeinstallprompt: show the button
  // with instructions instead.
  if (isIos() && !isStandalone()) setInstallButton(true);

  if (btn) {
    btn.addEventListener('click', async () => {
      if (pwa.installPrompt) {
        const prompt = pwa.installPrompt;
        pwa.installPrompt = null;
        prompt.prompt();
        await prompt.userChoice; // each prompt can be shown only once
        setInstallButton(false);
      } else if (isIos()) {
        toast('To install: tap the Share button (□↑), then "Add to Home Screen".', 'info', 8000);
      } else {
        toast('Use your browser menu and choose "Install app" or "Add to Home screen".', 'info', 6000);
      }
    });
  }

  window.addEventListener('offline', () =>
    toast('You are offline. Stockwise keeps working; your changes are saved on this device.', 'warning', 5000));
  window.addEventListener('online', () => toast('Back online.', 'success'));

  if (isStandalone()) requestPersistentStorage();
  registerServiceWorker();
}
