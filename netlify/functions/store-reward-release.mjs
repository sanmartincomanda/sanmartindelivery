import {
  getFirebaseAdmin,
  jsonResponse,
  verifyFirebaseRequest,
} from './_shared/poket.mjs';

// Returns the points of a Miembro Gold redemption when the store reserved them
// but the order was never saved (the customer saw an error at checkout).
//
// The store cannot do this itself: the database rules only let a customer
// lower their own balance. Without this, the points stay held and the next
// redemption is blocked until an administrator resolves it in Delivery Manager.
//
// Safety, in order:
// 1. Only the customer's own hold, not linked to an order, reserved in the
//    last 30 minutes. Older holds are left to Delivery Manager.
// 2. The redemption's ledger entry moves from "reserved" to "releasing". The
//    order rules accept a redemption only while it is "reserved", so from here
//    on no order can use this redemption.
// 3. If an order already uses it, the entry goes back to "reserved" and
//    nothing is returned: the order keeps the prize.
// 4. The account transaction returns the points once, with the same receipt
//    and ledger records as releaseStoreRewardReservation in
//    src/services/storeRewards.js (scripts/testStoreRewardReleaseApi.mjs
//    compares them).

export const STORE_REWARD_RELEASE_WINDOW_MS = 30 * 60 * 1000;
const ACCOUNTS_PATH = 'storeRewardAccounts';
const LEDGER_PATH = 'storeRewardTransactions';
const RELEASE_NOTE = 'El pedido no se pudo crear. Puntos devueltos automaticamente.';
const LOCKABLE_STATUSES = new Set(['requested', 'reserved']);
const RESERVATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

const roundPoints = (value) => Math.max(0, Math.trunc(Number(value || 0)));
// Balances can be negative after an annulment or a return (Miembro Gold, decision 6).
const roundSignedPoints = (value) => Math.trunc(Number(value || 0)) || 0;
const transactionKey = (value = '') => String(value || '').trim().replace(/[.#$/[\]]/g, '_');

const corsHeaders = (event = {}) => {
  const origin = String(event?.headers?.origin || event?.headers?.Origin || '').trim();
  const allowedOrigins = new Set([
    'https://tienda.sanmartinsr.com',
    'https://admintv.sanmartinsr.com',
    'https://localhost',
    'capacitor://localhost',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
  ]);
  return {
    'Access-Control-Allow-Origin': allowedOrigins.has(origin) ? origin : 'https://tienda.sanmartinsr.com',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};

const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });

const ledgerRecord = ({ customerId, rewardId, rewardName, points, balanceBefore, balanceAfter, note, createdAt }) => ({
  customerId,
  orderKey: '',
  rewardId: String(rewardId || '').trim(),
  rewardName: String(rewardName || '').trim(),
  type: 'reversed',
  status: 'applied',
  points: roundPoints(points),
  signedPoints: Number(points || 0),
  balanceBefore: roundSignedPoints(balanceBefore),
  balanceAfter: roundSignedPoints(balanceAfter),
  note,
  rewardSnapshot: null,
  createdAt,
});

const findOrderUsingReservation = async (database, uid, reservationId) => {
  const snapshot = await database.ref('orders').orderByChild('storeUserKey').equalTo(uid).once('value');
  return Object.entries(snapshot.val() || {}).find(
    ([, order]) => String(order?.rewardRedemption?.reservationId || '').trim() === reservationId
  )?.[0] || '';
};

// Admin SDK transactions start from the local cache. A fresh function has
// none, so the first run sees null: returning null there makes the server
// answer with the real value instead of committing anything.
const lockLedgerEntry = async (ledgerRef, now) => {
  let previousStatus = '';
  const result = await ledgerRef.transaction((current) => {
    previousStatus = '';
    if (current === null) return null;
    const status = String(current?.status || '');
    if (!LOCKABLE_STATUSES.has(status)) return undefined;
    previousStatus = status;
    return { ...current, status: 'releasing', releasingAt: now };
  }, undefined, false);
  return {
    locked: result.committed && Boolean(previousStatus),
    previousStatus,
    currentStatus: String(result.snapshot.val()?.status || ''),
  };
};

const unlockLedgerEntry = (ledgerRef, previousStatus) =>
  ledgerRef.transaction((current) => {
    if (current === null) return null;
    if (String(current?.status || '') !== 'releasing') return undefined;
    const { releasingAt, ...rest } = current;
    return { ...rest, status: previousStatus };
  }, undefined, false);

export const releaseRewardAfterFailedOrder = async (database, uid, payload = {}, now = Date.now()) => {
  const reservationId = String(payload?.reservationId || '').trim();
  if (!RESERVATION_ID_PATTERN.test(reservationId)) {
    throw fail(400, 'INVALID_RESERVATION', 'Premio invalido.');
  }

  const accountRef = database.ref(`${ACCOUNTS_PATH}/${uid}`);
  const account = (await accountRef.get()).val() || {};
  const previousRelease = account.releasedReservationIds?.[reservationId];
  if (previousRelease) {
    return { released: true, alreadyReleased: true, refundedPoints: roundPoints(previousRelease.points) };
  }
  const hold = account.holds?.[reservationId];
  if (!hold) {
    throw fail(404, 'HOLD_NOT_FOUND', 'No encontramos ese premio apartado.');
  }
  if (String(hold.orderKey || '').trim()) {
    throw fail(409, 'ORDER_LINKED', 'Ese premio ya va con un pedido.');
  }
  const requestedAt = Number(hold.requestedAt || 0);
  if (!(requestedAt > 0) || now - requestedAt > STORE_REWARD_RELEASE_WINDOW_MS) {
    throw fail(409, 'HOLD_TOO_OLD', 'Ese premio lleva mas de 30 minutos apartado.');
  }

  const ledgerPath = `${LEDGER_PATH}/${uid}`;
  const ledgerRef = database.ref(`${ledgerPath}/${transactionKey(reservationId)}`);
  const lock = await lockLedgerEntry(ledgerRef, now);
  if (!lock.locked) {
    throw fail(409, 'NOT_RELEASABLE', `El premio no se puede devolver (${lock.currentStatus || 'sin registro'}).`);
  }

  let releasedReceipt = null;
  try {
    if (await findOrderUsingReservation(database, uid, reservationId)) {
      throw fail(409, 'ORDER_EXISTS', 'Tu pedido si se registro con este premio.');
    }

    let receipt = null;
    let reason = 'hold_missing';
    const result = await accountRef.transaction((current) => {
      receipt = null;
      reason = 'hold_missing';
      if (current === null) return null;
      if (current.releasedReservationIds?.[reservationId]) {
        reason = 'already_released';
        return undefined;
      }
      if (current.settledReservationIds?.[reservationId]) {
        reason = 'already_settled';
        return undefined;
      }
      const currentHold = current.holds?.[reservationId];
      if (!currentHold) return undefined;
      if (String(currentHold.orderKey || '').trim()) {
        reason = 'order_linked';
        return undefined;
      }
      const { [reservationId]: _released, ...holds } = current.holds || {};
      const balanceBefore = roundSignedPoints(current.pointsBalance);
      const points = roundPoints(currentHold.points);
      receipt = {
        points,
        rewardId: String(currentHold.rewardId || ''),
        rewardName: String(currentHold.rewardName || ''),
        orderKey: '',
        balanceBefore,
        balanceAfter: balanceBefore + points,
        releasedAt: now,
        note: RELEASE_NOTE,
      };
      reason = 'released';
      const pendingReservationId = String(current.pendingReservationId || '').trim();
      return {
        ...current,
        pointsBalance: receipt.balanceAfter,
        holds,
        releasedReservationIds: { ...(current.releasedReservationIds || {}), [reservationId]: receipt },
        pendingReservationId: pendingReservationId === reservationId ? '' : pendingReservationId,
        updatedAt: now,
      };
    }, undefined, false);

    if (!result.committed || reason !== 'released' || !receipt) {
      throw fail(409, 'NOT_RELEASABLE', `El premio no se puede devolver (${reason}).`);
    }
    releasedReceipt = receipt;
  } catch (error) {
    await unlockLedgerEntry(ledgerRef, lock.previousStatus).catch(() => {});
    throw error;
  }

  const reverseKey = transactionKey(`reverse_${reservationId}`);
  await database.ref().update({
    [`${ledgerPath}/${transactionKey(reservationId)}/status`]: 'reversed',
    [`${ledgerPath}/${transactionKey(reservationId)}/reversedAt`]: releasedReceipt.releasedAt,
    [`${ledgerPath}/${transactionKey(reservationId)}/releasingAt`]: null,
    [`${ledgerPath}/${reverseKey}`]: ledgerRecord({
      customerId: uid,
      rewardId: releasedReceipt.rewardId,
      rewardName: releasedReceipt.rewardName,
      points: releasedReceipt.points,
      balanceBefore: releasedReceipt.balanceBefore,
      balanceAfter: releasedReceipt.balanceAfter,
      note: RELEASE_NOTE,
      createdAt: releasedReceipt.releasedAt,
    }),
  });

  return {
    released: true,
    alreadyReleased: false,
    refundedPoints: releasedReceipt.points,
    balanceAfter: releasedReceipt.balanceAfter,
  };
};

export const handler = async (event) => {
  const headers = corsHeaders(event);
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Metodo no permitido' }, headers);
  }

  try {
    const decodedToken = await verifyFirebaseRequest(event);
    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}') || {};
    } catch {
      throw fail(400, 'INVALID_BODY', 'Solicitud invalida.');
    }
    const { database } = getFirebaseAdmin();
    const result = await releaseRewardAfterFailedOrder(database, decodedToken.uid, payload);
    return jsonResponse(200, result, headers);
  } catch (error) {
    const statusCode = Number(error?.statusCode || (String(error?.code || '').startsWith('auth/') ? 401 : 500));
    if (statusCode >= 500) {
      console.error('Error devolviendo puntos de un canje sin pedido:', error?.message || error);
    }
    return jsonResponse(
      statusCode,
      {
        error: statusCode < 500 ? error.message : 'No pudimos devolver los puntos del premio.',
        code: error?.code && statusCode < 500 ? error.code : 'STORE_REWARD_RELEASE_ERROR',
      },
      headers
    );
  }
};
