import { useEffect } from 'react';

/*
 * Installed-app pieces of Puntos Gold, used ONLY by the /caja/ chunk:
 * - the manifest link and theme colour are added to <head> at runtime, so no
 *   other route ever sees a manifest;
 * - the service worker lives at /caja/sw.js with scope /caja/ and caches only
 *   the app shell (see public/caja/sw.js);
 * - Screen Wake Lock keeps the laptop screen on while the app is visible.
 */
export const CAJA_SCOPE = '/caja/';
export const MANIFEST_URL = '/caja/manifest.webmanifest';
export const SERVICE_WORKER_URL = '/caja/sw.js';

export function addManifestLink(doc = document) {
  if (!doc.querySelector('link[rel="manifest"]')) {
    const link = doc.createElement('link');
    link.rel = 'manifest';
    link.href = MANIFEST_URL;
    doc.head.appendChild(link);
  }
  if (!doc.querySelector('meta[name="theme-color"][data-caja]')) {
    const meta = doc.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#142c3c';
    meta.dataset.caja = '1';
    doc.head.appendChild(meta);
  }
  doc.title = 'Puntos Gold';
}

export async function registerCajaServiceWorker(nav = navigator) {
  if (!nav?.serviceWorker || typeof window === 'undefined' || !window.isSecureContext) return null;
  try {
    return await nav.serviceWorker.register(SERVICE_WORKER_URL, { scope: CAJA_SCOPE });
  } catch (error) {
    console.warn('Puntos Gold: no se pudo registrar el modo sin conexión.', error);
    return null;
  }
}

// Keeps the screen on. The browser drops the lock when the window is hidden,
// so it is asked for again each time the app becomes visible.
export function useWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.wakeLock?.request) return undefined;
    let lock = null;
    let cancelled = false;
    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        lock = null; // not allowed right now (battery saver, no gesture): try again on the next visibility change
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      lock?.release?.().catch(() => {});
    };
  }, [enabled]);
}
