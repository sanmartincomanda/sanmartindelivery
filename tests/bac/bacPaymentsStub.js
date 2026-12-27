// QA only (scripts/testBacTokenProbeUi.mjs): stands in for src/services/bacPayments.js
// so the card sheet can be checked alone. Records what the sheet asks for and
// lets the test push a payment status.
const calls = [];
const listeners = new Set();
window.__bacStub = {
  calls,
  push: (payment) => listeners.forEach((listener) => listener(payment)),
};
export const BAC_RESPONSE_ORIGIN = window.location.origin;
export const BAC_FRAME_URL = `${window.location.origin}/__qa/bac-frame`;
export const fetchBacAvailability = async () => ({ available: true, marginPercent: 10, maxScheduleDays: 3, windowMinutes: 30 });
export const startBacCardPayment = async (orderKey, options = {}) => {
  calls.push({ action: 'start', orderKey, ...options });
  return {
    reservedAmount: 715,
    redirectData: `<html><body>Página de pago de prueba ${calls.length}</body></html>`,
    frameTicket: `${Date.now()}.${'a'.repeat(43)}`,
  };
};
export const readBacPaymentStatus = async () => ({ payment: null, hold: 'bac' });
export const switchBacPaymentMethod = async (orderKey, method) => {
  calls.push({ action: 'switch_method', orderKey, method });
  return { ok: true };
};
// Like the real one: the payment node as it is.
export const subscribeBacPayment = (orderKey, onData) => {
  listeners.add(onData);
  return () => listeners.delete(onData);
};
export const bacStaffAction = async () => ({ ok: true });
