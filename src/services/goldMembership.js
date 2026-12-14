import { onValue, ref } from 'firebase/database';
import { database } from '../firebase.js';
import { DEFAULT_STORE_BRANCHES } from './storeBranches';

// Miembro Gold screen helpers for invoice points. Everything here reads only
// the signed-in customer's own nodes.

// goldPendingInvoices/{uid}/{invoiceId}: invoices detected for this customer
// that are not credited yet. Written by the server only (see the plan,
// "Puntos pendientes"): { points, reference, branchId, tillId, detectedAt,
// status: 'claimable' | 'review' }.
export const GOLD_PENDING_INVOICES_PATH = 'goldPendingInvoices';

export const normalizeGoldPendingInvoices = (value = {}) =>
  Object.entries(value && typeof value === 'object' ? value : {})
    .map(([id, item]) => ({
      id,
      points: Math.max(0, Math.trunc(Number(item?.points) || 0)),
      reference: String(item?.reference || ''),
      branchId: String(item?.branchId || ''),
      tillId: String(item?.tillId || ''),
      detectedAt: Number(item?.detectedAt) || 0,
      status: item?.status === 'review' ? 'review' : 'claimable',
    }))
    .filter((item) => item.points > 0)
    .sort((left, right) => right.detectedAt - left.detectedAt);

export const subscribeGoldPendingInvoices = (userKey, onData, onError) => {
  const cleanUserKey = String(userKey || '').trim();
  if (!cleanUserKey) {
    onData([]);
    return () => {};
  }
  return onValue(
    ref(database, `${GOLD_PENDING_INVOICES_PATH}/${cleanUserKey}`),
    (snapshot) => onData(normalizeGoldPendingInvoices(snapshot.val())),
    onError
  );
};

export const sumPendingPoints = (pending = []) =>
  (Array.isArray(pending) ? pending : []).reduce((total, item) => total + (Number(item.points) || 0), 0);

export const sumHeldPoints = (account = {}) =>
  Object.values(account?.holds && typeof account.holds === 'object' ? account.holds : {}).reduce(
    (total, hold) => total + Math.max(0, Math.trunc(Number(hold?.points) || 0)),
    0
  );

export const goldBranchName = (branchId = '') =>
  DEFAULT_STORE_BRANCHES[String(branchId || '').trim().toLowerCase()]?.shortName || String(branchId || '');

export const goldBranchTill = (branchId = '', tillId = '') =>
  [goldBranchName(branchId), tillId ? `Caja ${tillId}` : ''].filter(Boolean).join(', ');

const moneyFormat = new Intl.NumberFormat('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatGoldMoney = (value) => `C$ ${moneyFormat.format(Number(value) || 0)}`;

export const formatGoldPoints = (value) => {
  const points = Math.trunc(Number(value) || 0);
  return `${new Intl.NumberFormat('es-NI').format(points)} ${Math.abs(points) === 1 ? 'punto' : 'puntos'}`;
};

// Managua is UTC-6 all year.
const managuaDateTime = new Intl.DateTimeFormat('es-NI', {
  timeZone: 'America/Managua',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const managuaDate = new Intl.DateTimeFormat('es-NI', {
  timeZone: 'America/Managua',
  day: 'numeric',
  month: 'long',
});

export const formatGoldTimestamp = (value) => {
  const time = Number(value) || 0;
  return time > 0 ? managuaDateTime.format(new Date(time)) : '';
};

export const formatGoldDay = (value) => {
  const time = Number(value) || 0;
  return time > 0 ? managuaDate.format(new Date(time)) : '';
};

// SICAR dates come without a time zone ("2027-01-05T10:00:00"): they are
// already Managua time, so they are shown as written.
const sicarFormat = new Intl.DateTimeFormat('es-NI', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
export const formatSicarDate = (value = '') => {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!match) return String(value || '');
  const [, year, month, day, hour, minute] = match.map(Number);
  return sicarFormat.format(new Date(Date.UTC(year, month - 1, day, hour, minute)));
};

// Movement names in the customer's words.
export const describeGoldMovement = (transaction = {}) => {
  const type = String(transaction.type || '').trim().toLowerCase();
  const fromInvoice = transaction.source === 'gold_invoice';
  if (type === 'earned') return fromInvoice ? 'Compra en tienda' : 'Pedido en línea';
  if (type === 'adjusted') return 'Ajuste por devolución';
  if (type === 'reversed') return fromInvoice ? 'Anulación' : Number(transaction.signedPoints || 0) >= 0 ? 'Te devolvimos' : 'Anulación de pedido';
  if (type === 'expired' || type === 'expiry') return 'Vencimiento';
  if (type === 'redeemed') return 'Premio canjeado';
  if (type === 'manual' || type === 'manual_adjustment') return 'Ajuste';
  return 'Movimiento';
};

export const signedMovementPoints = (transaction = {}) => {
  const signed = Number(transaction.signedPoints);
  if (Number.isFinite(signed) && signed !== 0) return Math.trunc(signed);
  return Math.trunc(Number(transaction.points) || 0);
};
