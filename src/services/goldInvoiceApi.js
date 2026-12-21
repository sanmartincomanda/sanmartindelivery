import { auth } from '../firebase.js';
import { resolveFunctionOrigin } from './labEnvironment.js';

// Miembro Gold invoice points: calls to netlify/functions/gold-invoice.mjs.
// The QR token always goes in the body, never in a URL.

const GOLD_API_ORIGIN = resolveFunctionOrigin(import.meta.env.VITE_GOLD_API_ORIGIN, 'https://tienda.sanmartinsr.com');
const GOLD_API_URL = `${GOLD_API_ORIGIN}/.netlify/functions/gold-invoice`;
const REQUEST_TIMEOUT_MS = 20000;
const STATUS_CACHE_MS = 5 * 60 * 1000;

export const GOLD_PROGRAM_OFF = Object.freeze({ enabled: false, qrValidityHours: 24 });

const postGoldInvoice = async (body, { idToken = '' } = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(GOLD_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(data?.error || 'No pudimos revisar la factura. Probá de nuevo.'), {
        code: data?.code || `GOLD_HTTP_${response.status}`,
        status: response.status,
      });
    }
    return data;
  } catch (error) {
    if (error?.name === 'AbortError' || error instanceof TypeError) {
      throw Object.assign(new Error('Sin conexión. Revisá tu internet y probá de nuevo.'), { code: 'NETWORK' });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

let statusCache = { at: 0, promise: null };

// Whether the program is on. Fails closed: any error reads as off, and the
// store then shows the Gold screen exactly as before.
export const fetchGoldProgramStatus = ({ force = false, now = Date.now() } = {}) => {
  if (!force && statusCache.promise && now - statusCache.at < STATUS_CACHE_MS) return statusCache.promise;
  const promise = postGoldInvoice({ action: 'status' })
    .then((data) => ({
      enabled: data?.enabled === true,
      qrValidityHours: Math.max(1, Math.trunc(Number(data?.qrValidityHours) || 24)),
    }))
    .catch(() => {
      statusCache = { at: 0, promise: null };
      return GOLD_PROGRAM_OFF;
    });
  statusCache = { at: now, promise };
  return promise;
};

export const previewGoldInvoice = (token) => postGoldInvoice({ action: 'preview', token });

export const claimGoldInvoice = async (token) => {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(new Error('Iniciá sesión para sumar tus puntos.'), { code: 'SESSION_REQUIRED' });
  }
  const idToken = await user.getIdToken();
  return postGoldInvoice({ action: 'claim', token }, { idToken });
};
