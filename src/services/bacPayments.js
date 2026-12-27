// Store side of the BAC card payment (netlify/functions/bac-payment.mjs).
// The server decides everything; this only asks and listens.
import { onValue, ref } from 'firebase/database';
import { auth, database } from '../firebase';
import { resolveFunctionOrigin } from './labEnvironment.js';

const BAC_FUNCTION_ORIGIN = resolveFunctionOrigin(
  import.meta.env.VITE_BAC_API_ORIGIN || import.meta.env.VITE_POKET_API_ORIGIN, 'https://tienda.sanmartinsr.com'
);
const BAC_API_URL = `${BAC_FUNCTION_ORIGIN}/.netlify/functions/bac-payment`;

// Where the bank's result page comes from: only its messages are listened to.
export const BAC_RESPONSE_ORIGIN = new URL(BAC_FUNCTION_ORIGIN).origin;

// The page that shows Powertranz's answer inside the card frame (bacHostedPage.js).
export const BAC_FRAME_URL = `${BAC_FUNCTION_ORIGIN}/.netlify/functions/bac-hosted-frame`;

// Comanda calls the same function on the staff domain, like its other
// functions (staffSecurity.js).
const BAC_STAFF_API_URL = `${resolveFunctionOrigin(
  import.meta.env.VITE_STAFF_API_ORIGIN, 'https://admintv.sanmartinsr.com'
)}/.netlify/functions/bac-payment`;

const request = async (action, payload = {}, url = BAC_API_URL) => {
  const user = auth.currentUser;
  if (!user) throw Object.assign(new Error('Inicia sesion para pagar con tarjeta.'), { code: 'SESSION_REQUIRED' });
  const idToken = await user.getIdToken();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || 'No pudimos procesar el pago con tarjeta.'), {
      code: data?.code || `BAC_HTTP_${response.status}`,
      status: response.status,
    });
  }
  return data;
};

// Whether this customer can pay with BAC now. Any failure means "no": the
// store then shows exactly the payment methods it shows today.
export const fetchBacAvailability = async () => {
  try {
    const data = await request('config');
    return {
      available: data?.available === true,
      marginPercent: Number(data?.marginPercent ?? 10),
      maxScheduleDays: Number(data?.maxScheduleDays ?? 3),
      windowMinutes: Number(data?.windowMinutes ?? 30),
    };
  } catch {
    return { available: false };
  }
};

// saveCard: laboratorio only (the server ignores it elsewhere), see BacCardSheet.
export const startBacCardPayment = (orderKey, { saveCard = false } = {}) =>
  request('start', { orderKey, ...(saveCard ? { saveCard: true } : {}) });
export const readBacPaymentStatus = (orderKey) => request('status', { orderKey });
export const switchBacPaymentMethod = (orderKey, method) => request('switch_method', { orderKey, method });

// The payment record of one of the customer's orders (read-only for them).
export const subscribeBacPayment = (orderKey, onData) => {
  if (!orderKey) return () => {};
  return onValue(
    ref(database, `storePayments/bac/${orderKey}`),
    (snapshot) => onData(snapshot.val()),
    () => onData(null),
  );
};

// Staff (Comanda). The server checks the role and the order's branch on each one.
export const bacStaffAction = (action, orderKey, payload = {}) => request(action, { ...payload, orderKey }, BAC_STAFF_API_URL);
