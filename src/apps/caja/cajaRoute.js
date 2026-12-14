/*
 * Where Puntos Gold opens: admintv.sanmartinsr.com/caja/ (and /caja/ on a
 * local host, for development and the emulator tests). Pure and tiny, because
 * the web entry (src/main.jsx) uses it to pick the app before loading anything.
 * cocina, driver, crm and the store never open it.
 */
export const CAJA_PATH = '/caja/';
export const CAJA_HOSTS = Object.freeze(['admintv.sanmartinsr.com']);

const isLocalHost = (hostname = '') =>
  ['localhost', '127.0.0.1', '::1'].includes(hostname) || /^192\.168\.\d+\.\d+$/.test(hostname);

export const isCajaPath = (pathname = '') => /^\/caja(\/|$)/i.test(String(pathname || ''));

export const isCajaLocation = ({ hostname = '', pathname = '' } = {}) => {
  const host = String(hostname || '').trim().toLowerCase();
  return (CAJA_HOSTS.includes(host) || isLocalHost(host)) && isCajaPath(pathname);
};

// The service worker's scope is /caja/, so the app always lives under it.
export const canonicalCajaPath = (pathname = '') => (/^\/caja\/?$/i.test(String(pathname || '')) ? CAJA_PATH : String(pathname || ''));
