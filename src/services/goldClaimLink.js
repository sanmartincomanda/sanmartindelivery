// Miembro Gold: the link inside the QR of the till display.
//
// Contract with the SICAR connector (docs/gold-sicar-qr-plan.md, "Enlace del QR"):
//   https://tienda.sanmartinsr.com/gold/factura#t=<token>
// - token: 16 random bytes in base64url, 22 characters [A-Za-z0-9_-].
// - It travels in the fragment (#), which the browser never sends to a
//   server, so it stays out of Netlify logs, analytics and Referer.
// - No amounts, points or customer data in the link.
//
// The store keeps the token in sessionStorage while the customer signs in, and
// removes it from the address bar as soon as the page opens.

export const GOLD_CLAIM_ORIGIN = 'https://tienda.sanmartinsr.com';
export const GOLD_CLAIM_PATH = '/gold/factura';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const PENDING_KEY = 'sanmartin_gold_invoice_claim';
// Long enough to sign in or create an account; the QR itself is valid 24 h.
export const GOLD_PENDING_CLAIM_TTL_MS = 30 * 60 * 1000;

export const isGoldClaimToken = (value) => TOKEN_PATTERN.test(String(value || ''));

export const buildGoldClaimUrl = (token) => {
  if (!isGoldClaimToken(token)) throw new Error('Token de factura invalido.');
  return `${GOLD_CLAIM_ORIGIN}${GOLD_CLAIM_PATH}#t=${token}`;
};

export const isGoldClaimPath = (pathname = '') =>
  String(pathname || '').replace(/\/+$/, '').toLowerCase() === GOLD_CLAIM_PATH;

export const readGoldTokenFromHash = (hash = '') => {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const token = params.get('t') || '';
  return isGoldClaimToken(token) ? token : '';
};

// Only our own claim links count. Anything else read by the scanner is ignored.
export const parseGoldClaimUrl = (text, { allowedOrigins = [GOLD_CLAIM_ORIGIN] } = {}) => {
  let url;
  try {
    url = new URL(String(text || '').trim());
  } catch {
    return '';
  }
  if (!allowedOrigins.includes(url.origin)) return '';
  if (!isGoldClaimPath(url.pathname)) return '';
  return readGoldTokenFromHash(url.hash);
};

const storage = (win) => {
  try {
    return win?.sessionStorage || null;
  } catch {
    return null;
  }
};

export const savePendingGoldClaim = (token, { win = globalThis.window, now = Date.now() } = {}) => {
  if (!isGoldClaimToken(token)) return false;
  try {
    storage(win)?.setItem(PENDING_KEY, JSON.stringify({ token, savedAt: now }));
    return true;
  } catch {
    return false;
  }
};

export const readPendingGoldClaim = ({ win = globalThis.window, now = Date.now() } = {}) => {
  try {
    const saved = JSON.parse(storage(win)?.getItem(PENDING_KEY) || 'null');
    if (!saved || !isGoldClaimToken(saved.token)) return '';
    if (!(now - Number(saved.savedAt || 0) <= GOLD_PENDING_CLAIM_TTL_MS)) {
      storage(win)?.removeItem(PENDING_KEY);
      return '';
    }
    return saved.token;
  } catch {
    return '';
  }
};

export const clearPendingGoldClaim = ({ win = globalThis.window } = {}) => {
  try {
    storage(win)?.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
};

// Runs once when the store opens, before it rewrites the address to the branch
// path. Keeps the token for the claim screen and takes it out of the address bar.
export const captureGoldClaimFromLocation = ({ win = globalThis.window } = {}) => {
  if (!win?.location || !isGoldClaimPath(win.location.pathname)) return '';
  const token = readGoldTokenFromHash(win.location.hash);
  if (token) savePendingGoldClaim(token, { win });
  try {
    win.history.replaceState(win.history.state, '', `/${win.location.search || ''}`);
  } catch {
    // The address keeps the link; the claim still works.
  }
  return token;
};
