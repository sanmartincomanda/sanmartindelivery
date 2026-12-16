/*
 * Puntos por factura (Delivery Manager): Firebase reads and writes of an
 * administrator. Every read is bounded:
 *   goldInvoiceSettings          one small node
 *   goldConnectorState           one small node per branch
 *   goldInvoices by detectedAt   one Managua day, at most INVOICE_DAY_LIMIT
 *   goldInvoices by status       status = review, at most REVIEW_QUEUE_LIMIT
 *   goldInvoices/{invoiceId}     one invoice, while its detail is open
 *   storeUsers/{uid}/codigo      one value, only when a claimed invoice is opened
 * Never goldInvoiceTokens, goldDisplays, goldEarnRegistry or customer accounts.
 * Writes: only goldInvoiceSettings (the rule validates each field). The
 * actions on an invoice go through the gold-invoice function (Admin SDK).
 */
import {
  endAt,
  equalTo,
  get,
  limitToFirst,
  limitToLast,
  onValue,
  orderByChild,
  query,
  ref,
  serverTimestamp,
  startAt,
  update,
} from 'firebase/database';
import { auth, database } from '../../../firebase.js';
import { isSafeInvoiceId } from '../../../services/goldInvoiceCore.js';
import { buildProgramSwitch, buildSettingsUpdate, INVOICE_DAY_LIMIT, REVIEW_QUEUE_LIMIT } from './goldAdminModel.js';

const SETTINGS_PATH = 'goldInvoiceSettings';

const listen = (target, onData, onError) =>
  onValue(
    target,
    (snapshot) => onData(snapshot.val()),
    (error) => onError?.(error)
  );

export const subscribeGoldSettings = (onData, onError) => listen(ref(database, SETTINGS_PATH), onData, onError);

export const subscribeConnectorStates = (onData, onError) => listen(ref(database, 'goldConnectorState'), onData, onError);

export const subscribeInvoicesOfDay = ({ from, to }, onData, onError) =>
  listen(
    query(ref(database, 'goldInvoices'), orderByChild('detectedAt'), startAt(from), endAt(to), limitToLast(INVOICE_DAY_LIMIT)),
    onData,
    onError
  );

export const subscribeReviewQueue = (onData, onError) =>
  listen(
    query(ref(database, 'goldInvoices'), orderByChild('status'), equalTo('review'), limitToFirst(REVIEW_QUEUE_LIMIT)),
    onData,
    onError
  );

// The invoice open in the detail sheet: one small node, while it is open.
export const subscribeInvoice = (invoiceId, onData, onError) => {
  if (!isSafeInvoiceId(invoiceId)) return () => {};
  return listen(ref(database, `goldInvoices/${invoiceId}`), onData, onError);
};

export const fetchStoreCustomerCode = async (uid) => {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid || ''))) return '';
  const snapshot = await get(ref(database, `storeUsers/${uid}/codigo`));
  return String(snapshot.val() || '');
};

const currentUid = () => {
  const uid = auth.currentUser?.uid;
  if (!uid) throw Object.assign(new Error('Tu sesión venció. Volvé a iniciar sesión.'), { code: 'NO_SESSION' });
  return uid;
};

export const saveGoldSettings = (values, storedRaw) =>
  update(ref(database, SETTINGS_PATH), buildSettingsUpdate(values, storedRaw, { uid: currentUid(), updatedAt: serverTimestamp() }));

export const setGoldProgramEnabled = (enabled) =>
  update(ref(database, SETTINGS_PATH), buildProgramSwitch(enabled, { uid: currentUid(), updatedAt: serverTimestamp() }));

// ---------------------------------------------------------------------------
// gold-invoice function, admin actions
// ---------------------------------------------------------------------------
const GOLD_ADMIN_API_ORIGIN = String(import.meta.env?.VITE_GOLD_ADMIN_API_ORIGIN || 'https://admintv.sanmartinsr.com').replace(/\/$/, '');
const REQUEST_TIMEOUT_MS = 20000;

const callGoldAdmin = async (body) => {
  currentUid();
  const token = await auth.currentUser.getIdToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${GOLD_ADMIN_API_ORIGIN}/.netlify/functions/gold-invoice`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(result.error || 'No se pudo completar. Probá de nuevo.'), {
        code: result.code || 'ERROR',
        status: response.status,
      });
    }
    return result;
  } catch (error) {
    if (error?.name === 'AbortError' || error instanceof TypeError) {
      throw Object.assign(new Error('Sin conexión con el servidor. Revisá internet y probá de nuevo.'), { code: 'NETWORK' });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

export const recoverInvoiceQr = (invoiceId, reason) => callGoldAdmin({ action: 'adminRecover', invoiceId, reason });

export const resolveInvoiceReview = (invoiceId, resolution, reason) =>
  callGoldAdmin({ action: 'adminResolve', invoiceId, resolution, reason });
