import { auth } from '../firebase.js';
import { resolveFunctionOrigin } from './labEnvironment.js';

// The apps call the published site, like the first-order gift does.
const STORE_FUNCTION_ORIGIN = resolveFunctionOrigin(
  (import.meta.env || {}).VITE_INCENTIVES_API_ORIGIN, 'https://tienda.sanmartinsr.com'
);

// Asks the server to return the points of a redemption whose order was not
// saved. Resolves to 'released', 'order_exists' or 'kept' (the points stay
// held and Delivery Manager resolves them); it never throws.
export async function releaseRewardAfterFailedOrder({
  reservationId,
  user = auth.currentUser,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanReservationId = String(reservationId || '').trim();
  if (!cleanReservationId || !user) return 'kept';
  try {
    const idToken = await user.getIdToken();
    const response = await fetchImpl(`${STORE_FUNCTION_ORIGIN}/.netlify/functions/store-reward-release`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reservationId: cleanReservationId }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data?.released === true) return 'released';
    if (data?.code === 'ORDER_EXISTS' || data?.code === 'ORDER_LINKED') return 'order_exists';
    console.warn('No se pudieron devolver los puntos del premio:', data?.code || response.status);
    return 'kept';
  } catch (error) {
    console.warn('No se pudieron devolver los puntos del premio:', error);
    return 'kept';
  }
}

export const getFailedOrderRewardMessage = (outcome) => {
  if (outcome === 'released') return 'Los puntos del premio ya volvieron a tu cuenta.';
  if (outcome === 'order_exists') {
    return 'Tu pedido con el premio sí quedó registrado. Revisa tus pedidos antes de enviarlo otra vez.';
  }
  if (outcome === 'kept') {
    return 'Los puntos del premio quedaron apartados. Escríbenos por WhatsApp y te los devolvemos.';
  }
  return '';
};
