import { auth } from '../firebase.js';
import { resolveFunctionOrigin } from './labEnvironment.js';

// Internal staff checks that must not live in the browser bundle:
// supervisor PINs and the Storage upload claim. See netlify/functions/staff-security.mjs.
const STAFF_API_ORIGIN = resolveFunctionOrigin(
  import.meta.env?.VITE_STAFF_API_ORIGIN, 'https://admintv.sanmartinsr.com'
);

const REQUEST_TIMEOUT_MS = 15000;

async function callStaffSecurity(action, payload = {}) {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(new Error('Iniciá sesión para continuar.'), { code: 'NO_SESSION' });
  }

  const token = await user.getIdToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${STAFF_API_ORIGIN}/.netlify/functions/staff-security`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action }),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(result.error || 'No se pudo validar la solicitud. Intentá de nuevo.'), {
        code: result.code || 'ERROR',
        status: response.status,
      });
    }
    return result;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw Object.assign(new Error('El servidor tardó en responder. Revisá la conexión e intentá de nuevo.'), {
        code: 'TIMEOUT',
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const isWrongPinError = (error) => error?.code === 'WRONG_PIN';

export function verifyStaffPin(purpose, pin) {
  return callStaffSecurity('verify-pin', { purpose, pin: String(pin ?? '').trim() });
}

export async function ensureStaffUploadAccess() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Iniciá sesión para subir fotos.');
  }

  const current = await user.getIdTokenResult();
  if (current?.claims?.staffRole === 'admin') {
    return true;
  }

  const result = await callStaffSecurity('sync-claims');
  if (result.staffRole !== 'admin') {
    throw new Error('Solo un administrador puede subir fotos de la tienda.');
  }
  await user.getIdToken(true);
  return true;
}
