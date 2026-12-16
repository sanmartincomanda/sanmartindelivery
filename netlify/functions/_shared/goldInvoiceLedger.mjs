// Miembro Gold invoice ledger. Runs only with the Firebase Admin SDK: the
// gold-invoice function uses it today and the SICAR connector will call the
// annulment and return helpers later. Nothing here touches SICAR.
//
// Crediting an invoice is one movement however many times it is attempted:
//   1. goldEarnRegistry/inv_{invoiceId}  transaction: a single winner (uid)
//   2. storeRewardAccounts/{uid}         transaction: earnedOrderPoints/inv_{id}
//   3. storeRewardTransactions/{uid}/earned_inv_{id}  created once
//   4. goldInvoices/{id}                 transaction: closed as claimed
// Every step is keyed, so a retry by the same customer, or repairStaleGoldClaims,
// continues from wherever an earlier attempt stopped.
//
// Transaction callbacks may first run with a guessed null. Returning undefined
// then would abort without asking the server, so on null they return null:
// the server rejects that guess and runs the callback again with the real value.
import crypto from 'node:crypto';
import { normalizeStoreRewardSettings } from '../../../src/services/storeRewardFormula.js';
import {
  applyInvoiceDeduction,
  computeAnnulmentDeduction,
  computeReturnDeduction,
  computeReturnTarget,
  effectiveInvoiceStatus,
  GOLD_INVOICE_EXPIRED,
  GOLD_INVOICE_STATUS,
  GOLD_PATHS,
  GOLD_STATUS_MESSAGES,
  goldEarnKey,
  goldReturnKey,
  goldReversalKey,
  hourBucket,
  invoiceCustomerCheck,
  isInvoiceInScope,
  isSafeInvoiceId,
  isSafeReturnDocId,
  isWellFormedGoldToken,
  managuaDayKey,
  normalizeGoldInvoiceSettings,
  qrExpiresAt,
  roundMoney,
} from '../../../src/services/goldInvoiceCore.js';
import { goldOrderPurchaseKey, isSafeOrderKey } from '../../../src/services/goldOnlineRewards.js';

export const GOLD_GENERIC_INVALID = 'Este QR no es válido.';

const fail = (message, statusCode, code) => {
  throw Object.assign(new Error(message), { statusCode, code });
};

export const hashGoldToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// What the connector will do for each eligible invoice: the full token lives
// only in the QR and on the till display; Firebase keeps its hash.
export const mintGoldToken = () => {
  const token = crypto.randomBytes(16).toString('base64url');
  return { token, tokenHash: hashGoldToken(token) };
};

export const hashClientIp = (ip) =>
  crypto.createHash('sha256').update(`gold-preview|${String(ip || 'unknown').trim()}`).digest('hex').slice(0, 32);

export const loadGoldSettings = async (database) =>
  normalizeGoldInvoiceSettings((await database.ref(GOLD_PATHS.settings).get()).val());

export const loadRewardSettings = async (database) =>
  normalizeStoreRewardSettings((await database.ref('storeRewardSettings').get()).val());

const invoiceRef = (database, invoiceId) => database.ref(`${GOLD_PATHS.invoices}/${invoiceId}`);
const registryRef = (database, invoiceId) => database.ref(`${GOLD_PATHS.registry}/${goldEarnKey(invoiceId)}`);

// Who owns an invoice is decided only by what the server confirmed. Within one
// process, a plain read of a watched path, and the first run of a transaction,
// both include writes this process sent and the server has not accepted yet
// (another request's attempt, which the server may still refuse). So no
// transaction here aborts because of a value it sees: it writes that value back
// unchanged, the server accepts the write only if it holds the same value, and
// otherwise the SDK runs it again with the server's value. Only a committed
// snapshot is trusted.
const confirmOnServer = (current) => current;

// The registry entry as the server holds it (a write of the same value).
const confirmedRegistry = async (database, invoiceId) =>
  (await registryRef(database, invoiceId).transaction(confirmOnServer)).snapshot.val();

const resolveInvoiceByToken = async (database, token) => {
  if (!isWellFormedGoldToken(token)) return null;
  const tokenHash = hashGoldToken(token);
  const index = (await database.ref(`${GOLD_PATHS.tokens}/${tokenHash}`).get()).val();
  const invoiceId = String(index?.invoiceId || '');
  if (!isSafeInvoiceId(invoiceId)) return null;
  const invoice = (await invoiceRef(database, invoiceId).get()).val();
  if (!invoice || invoice.tokenHash !== tokenHash) return null;
  return { invoiceId, invoice };
};

const assertEnabled = (settings) => {
  if (!settings.enabled) fail('Programa no disponible.', 503, 'PROGRAM_DISABLED');
};

// Bounded cleanup of old counters: an ordered key query, never a full read.
const pruneOldBuckets = async (ref, oldestKeptKey) => {
  const snapshot = await ref.orderByKey().endBefore(oldestKeptKey).limitToFirst(5).get();
  if (!snapshot.exists()) return;
  const removal = {};
  snapshot.forEach((child) => {
    removal[child.key] = null;
  });
  await ref.update(removal);
};

const consumePreviewLimit = async (database, { ipHash, now, settings }) => {
  const bucket = hourBucket(now);
  const root = database.ref(`${GOLD_PATHS.limits}/preview`);
  const result = await root.child(`${bucket}/${ipHash}`).transaction((count) => {
    const current = Number(count) || 0;
    return current >= settings.previewLimitPerHour ? undefined : current + 1;
  });
  await pruneOldBuckets(root, String(Number(bucket) - 1)).catch(() => {});
  if (!result.committed) fail('Demasiadas consultas. Probá de nuevo en un rato.', 429, 'PREVIEW_LIMIT');
};

export const publicInvoiceView = (invoice, status, settings) => ({
  status,
  message: GOLD_STATUS_MESSAGES[status] || GOLD_STATUS_MESSAGES[GOLD_INVOICE_STATUS.REVIEW],
  branchId: String(invoice.branchId || ''),
  tillId: String(invoice.tillId || ''),
  reference: String(invoice.reference || ''),
  sicarDate: String(invoice.sicarDate || ''),
  eligibleAmount: roundMoney(invoice.eligibleAmount),
  points: Math.max(0, Math.trunc(Number(invoice.points) || 0)),
  bearer: invoiceCustomerCheck(invoice).bearer,
  expiresAt: qrExpiresAt(invoice, settings),
});

// status: no session, no token. Only whether the program is on and how long a
// QR lasts, so the store knows whether to show anything new.
export const goldProgramStatus = async (database) => {
  const settings = await loadGoldSettings(database);
  return { enabled: settings.enabled === true, qrValidityHours: settings.qrValidityHours };
};

// preview: no session. Its only effects are the per-IP-hash counter and
// openedAt, which tells the till display that the QR was opened.
export const previewGoldInvoice = async (database, { token, ipHash, now = Date.now() }) => {
  const settings = await loadGoldSettings(database);
  assertEnabled(settings);
  await consumePreviewLimit(database, { ipHash, now, settings });
  const found = await resolveInvoiceByToken(database, token);
  if (!found) fail(GOLD_GENERIC_INVALID, 404, 'INVALID_QR');
  if (!found.invoice.openedAt) {
    await invoiceRef(database, found.invoiceId).child('openedAt').transaction((value) => value || now);
  }
  return publicInvoiceView(found.invoice, effectiveInvoiceStatus(found.invoice, now, settings), settings);
};

const statusFailure = (status) => {
  switch (status) {
    case GOLD_INVOICE_STATUS.CLAIMABLE:
      return null;
    case GOLD_INVOICE_EXPIRED:
      return [410, 'EXPIRED'];
    case GOLD_INVOICE_STATUS.VOIDED:
      return [410, 'VOIDED'];
    case GOLD_INVOICE_STATUS.RETURNED:
      return [410, 'RETURNED'];
    case GOLD_INVOICE_STATUS.LINKED_ONLINE:
      return [409, 'LINKED_ONLINE'];
    case GOLD_INVOICE_STATUS.CLAIMED:
      return [409, 'ALREADY_CLAIMED'];
    default:
      return [409, 'IN_REVIEW'];
  }
};

const registerFailedAttempt = async (database, invoiceId, settings, now) => {
  await invoiceRef(database, invoiceId).transaction((invoice) => {
    if (!invoice) return invoice;
    const failedAttempts = (Number(invoice.failedAttempts) || 0) + 1;
    const next = { ...invoice, failedAttempts, lastFailedAttemptAt: now };
    if (failedAttempts >= settings.maxFailedAttemptsPerInvoice && invoice.status === GOLD_INVOICE_STATUS.CLAIMABLE) {
      next.status = GOLD_INVOICE_STATUS.REVIEW;
      next.reviewReason = 'too_many_attempts';
      next.statusHistory = { ...(invoice.statusHistory || {}), [`${now}_review`]: { status: 'review', at: now, reason: 'too_many_attempts' } };
    }
    return next;
  });
};

const reserveDailySlot = async (database, { uid, now, settings }) => {
  const day = managuaDayKey(now);
  const root = database.ref(`${GOLD_PATHS.limits}/claims`);
  const result = await root.child(`${day}/${uid}`).transaction((count) => {
    const current = Number(count) || 0;
    return current >= settings.maxClaimsPerAccountPerDay ? undefined : current + 1;
  });
  const yesterday = managuaDayKey(now - 24 * 60 * 60 * 1000);
  await pruneOldBuckets(root, yesterday).catch(() => {});
  return result.committed;
};

const transactionRecord = ({ uid, invoiceId, invoice, type, points, signedPoints, balanceBefore, balanceAfter, note, now, extra = {} }) => ({
  customerId: uid,
  orderKey: '',
  rewardId: '',
  rewardName: '',
  type,
  status: 'applied',
  points,
  signedPoints,
  balanceBefore,
  balanceAfter,
  note,
  rewardSnapshot: null,
  source: 'gold_invoice',
  invoiceId,
  branchId: String(invoice?.branchId || ''),
  tillId: String(invoice?.tillId || ''),
  reference: String(invoice?.reference || ''),
  eligibleAmount: roundMoney(invoice?.eligibleAmount),
  formulaVersion: Number(invoice?.formulaVersion) || 0,
  createdAt: now,
  ...extra,
});

const createOnce = (ref, value) => ref.transaction((current) => (current ? undefined : value));

const isSafeDisplayId = (value) => /^[a-z0-9_-]{1,64}$/.test(String(value || ''));

// The till display shows "Puntos acreditados" when its ticket turns claimed:
// status, claimedAt and the removal of the token go in one write. The invoice
// names its display (displayId, written by the connector); a ticket the
// connector has not written, or already removed, is left alone. The claim is
// already complete here, so a failure only delays the display, which the
// connector also corrects on its next pass.
const markDisplayTicketClaimed = async (database, { invoiceId, invoice, claimedAt }) => {
  if (!isSafeDisplayId(invoice?.displayId)) return false;
  try {
    const result = await database
      .ref(`${GOLD_PATHS.displays}/${invoice.displayId}/tickets/${invoiceId}`)
      .transaction((ticket) => {
        // The first run sees only the local cache: writing null back makes the
        // server answer with the ticket it holds, if any (null stays null).
        if (ticket == null) return null;
        if (ticket.status === 'claimed') return undefined;
        const { token, ...rest } = ticket;
        return { ...rest, status: 'claimed', claimedAt };
      });
    return result.snapshot.val()?.status === 'claimed';
  } catch (error) {
    console.warn('gold display ticket not updated', invoiceId, error?.message || error);
    return false;
  }
};

// One purchase earns once (plan, section 7). An invoice linked to an online
// order (orderKey, written by the connector) also takes
// goldEarnRegistry/order_{orderKey}, the entry the integrator takes before
// crediting the order. An order credited before the activation has no entry:
// its own record says whether it earned.
const claimLinkedOrderPurchase = async (database, { orderKey, invoiceId, uid, now }) => {
  const purchaseKey = goldOrderPurchaseKey(orderKey);
  const [rewardPoints, storeUserKey] = await Promise.all([
    database.ref(`orders/${orderKey}/rewardPoints`).get().then((snapshot) => snapshot.val()),
    database.ref(`orders/${orderKey}/storeUserKey`).get().then((snapshot) => snapshot.val()),
  ]);
  const earnedOnline = rewardPoints?.awarded === true && rewardPoints?.reversed !== true;
  const result = await database.ref(`${GOLD_PATHS.registry}/${purchaseKey}`).transaction((current) => {
    if (current) return confirmOnServer(current);
    return earnedOnline
      ? { purchaseKey, orderKey, uid: String(storeUserKey || ''), source: 'online', state: 'credited', backfilledFrom: 'order', createdAt: now, updatedAt: now }
      : { purchaseKey, orderKey, uid, source: 'gold_invoice', invoiceId, state: 'claimed', createdAt: now, updatedAt: now };
  });
  const entry = result.committed ? result.snapshot.val() : null;
  return { ours: entry?.source === 'gold_invoice' && entry?.invoiceId === invoiceId, entry };
};

// The online order of this purchase already earned: the invoice closes as
// linked_online and gives nothing.
const closeAsLinkedOnline = async (database, { invoiceId, now }) => {
  await invoiceRef(database, invoiceId).transaction((invoice) => {
    if (invoice == null) return null;
    if (invoice.status !== GOLD_INVOICE_STATUS.CLAIMABLE && invoice.status !== GOLD_INVOICE_STATUS.REVIEW) {
      return confirmOnServer(invoice);
    }
    return {
      ...invoice,
      status: GOLD_INVOICE_STATUS.LINKED_ONLINE,
      statusHistory: { ...(invoice.statusHistory || {}), [`${now}_linked_online`]: { status: 'linked_online', at: now } },
    };
  });
  await registryRef(database, invoiceId).update({ state: GOLD_INVOICE_STATUS.LINKED_ONLINE, updatedAt: now });
};

// Steps 2 to 4, then the adjustments an annulment or return registered while
// the claim was in flight. Safe to run any number of times.
export const completeGoldClaim = async (database, { invoiceId, uid, now = Date.now(), hooks = {}, owner = null }) => {
  const earnKey = goldEarnKey(invoiceId);
  const registry = owner || (await confirmedRegistry(database, invoiceId));
  if (!uid || registry?.uid !== uid) fail(GOLD_STATUS_MESSAGES[GOLD_INVOICE_STATUS.CLAIMED], 409, 'ALREADY_CLAIMED');
  const fresh = (await invoiceRef(database, invoiceId).get()).val() || {};
  const accountRef = database.ref(`${GOLD_PATHS.accounts}/${uid}`);
  const stopped = [GOLD_INVOICE_STATUS.VOIDED, GOLD_INVOICE_STATUS.RETURNED].includes(fresh.status);

  const linkedOrderKey = String(fresh.orderKey || '').trim();
  if (!stopped && isSafeOrderKey(linkedOrderKey)) {
    const purchase = await claimLinkedOrderPurchase(database, { orderKey: linkedOrderKey, invoiceId, uid, now });
    if (!purchase.ours) {
      await closeAsLinkedOnline(database, { invoiceId, now });
      const account = (await accountRef.get()).val() || {};
      return {
        invoiceId,
        status: GOLD_INVOICE_STATUS.LINKED_ONLINE,
        points: 0,
        balance: Math.trunc(Number(account.pointsBalance) || 0),
        sicarCustomerUpdate: 'not_needed',
      };
    }
  }

  // Stopped: only an earlier credit matters, and the adjustments take it back.
  let credit = stopped ? (await accountRef.child(`earnedOrderPoints/${earnKey}`).get()).val() : null;
  if (!stopped) {
    const points = Math.max(0, Math.trunc(Number(fresh.points) || 0));
    const result = await accountRef.transaction((current) => {
      const account = current || { customerId: uid, pointsBalance: 0, lifetimePointsEarned: 0, lifetimePointsRedeemed: 0, createdAt: now };
      if (account.earnedOrderPoints?.[earnKey]) return confirmOnServer(current);
      const balanceBefore = Math.trunc(Number(account.pointsBalance) || 0);
      const balanceAfter = balanceBefore + points;
      return {
        ...account,
        customerId: account.customerId || uid,
        pointsBalance: balanceAfter,
        lifetimePointsEarned: Math.max(0, Math.trunc(Number(account.lifetimePointsEarned) || 0)) + points,
        earnedOrderPoints: {
          ...(account.earnedOrderPoints || {}),
          [earnKey]: { points, awardedAt: now, source: 'gold_invoice', invoiceId, deducted: 0, balanceBefore, balanceAfter },
        },
        // Earning restarts the Miembro Gold expiry clock (decision 9).
        goldExpiryCheckAt: now,
        goldExpiryNotice: null,
        updatedAt: now,
        createdAt: account.createdAt || now,
      };
    });
    credit = result.snapshot.child(`earnedOrderPoints/${earnKey}`).val();
  }
  await hooks.afterCredit?.();

  if (credit) {
    await createOnce(
      database.ref(`${GOLD_PATHS.transactions}/${uid}/earned_${earnKey}`),
      transactionRecord({
        uid,
        invoiceId,
        invoice: fresh,
        type: 'earned',
        points: credit.points,
        signedPoints: credit.points,
        balanceBefore: credit.balanceBefore,
        balanceAfter: credit.balanceAfter,
        note: 'Puntos por factura en tienda.',
        now: credit.awardedAt || now,
      })
    );
  }
  await hooks.afterTransaction?.();

  const closed = await invoiceRef(database, invoiceId).transaction((invoice) => {
    if (!invoice) return invoice;
    // The registry already chose this customer: only an annulment or a full
    // return that arrived in the meantime keeps the invoice from closing.
    if (!credit) return undefined;
    if ([GOLD_INVOICE_STATUS.CLAIMED, GOLD_INVOICE_STATUS.VOIDED, GOLD_INVOICE_STATUS.RETURNED].includes(invoice.status)) {
      return confirmOnServer(invoice);
    }
    return {
      ...invoice,
      status: GOLD_INVOICE_STATUS.CLAIMED,
      claim: {
        uid,
        claimedAt: now,
        points: credit.points,
        balanceAfter: credit.balanceAfter,
        // Intent only: nothing is written to SICAR until that step is approved.
        sicarCustomerUpdate: registry.sicarCustomerUpdate || 'not_needed',
      },
      statusHistory: { ...(invoice.statusHistory || {}), [`${now}_claimed`]: { status: 'claimed', at: now } },
    };
  });
  const finalInvoice = closed.snapshot.val() || fresh;

  if (credit) await reconcileInvoiceAdjustments(database, { invoiceId, uid, invoice: finalInvoice, now });
  const finalState = finalInvoice.status === GOLD_INVOICE_STATUS.CLAIMED ? 'claimed' : String(finalInvoice.status || 'review');
  await registryRef(database, invoiceId).update({ state: finalState, updatedAt: now, ...(credit ? { points: credit.points } : {}) });
  if (finalState === 'claimed') {
    await markDisplayTicketClaimed(database, { invoiceId, invoice: finalInvoice, claimedAt: Number(finalInvoice.claim?.claimedAt) || now });
  }

  const account = (await accountRef.get()).val() || {};
  return {
    invoiceId,
    status: finalState,
    points: credit?.points || 0,
    balance: Math.trunc(Number(account.pointsBalance) || 0),
    sicarCustomerUpdate: finalInvoice.claim?.sicarCustomerUpdate || 'not_needed',
  };
};

// claim: a signed-in store client claims the invoice behind a QR token.
export const claimGoldInvoice = async (database, { uid, token, now = Date.now(), hooks = {} }) => {
  const settings = await loadGoldSettings(database);
  assertEnabled(settings);
  const [role, storeUser] = await Promise.all([
    database.ref(`${GOLD_PATHS.userRoles}/${uid}/role`).get().then((snapshot) => snapshot.val()),
    database.ref(`${GOLD_PATHS.storeUsers}/${uid}`).get().then((snapshot) => snapshot.val()),
  ]);
  if (role !== 'client' || !storeUser) {
    fail('Necesitás tu cuenta de la tienda para sumar puntos.', 403, 'STORE_ACCOUNT_REQUIRED');
  }

  const found = await resolveInvoiceByToken(database, token);
  if (!found) fail(GOLD_GENERIC_INVALID, 404, 'INVALID_QR');
  const { invoiceId, invoice } = found;

  // A customer who already won this invoice continues from where it stopped.
  const registry = await confirmedRegistry(database, invoiceId);
  if (registry?.uid === uid) {
    return claimOutcome(await completeGoldClaim(database, { invoiceId, uid, now, hooks, owner: registry }), true);
  }
  if (registry) fail(GOLD_STATUS_MESSAGES[GOLD_INVOICE_STATUS.CLAIMED], 409, 'ALREADY_CLAIMED');

  // The invoice read may be newer than the registry read (different caches).
  // A closed invoice names its owner, written once after the registry win.
  const status = effectiveInvoiceStatus(invoice, now, settings);
  if (status === GOLD_INVOICE_STATUS.CLAIMED) {
    if (invoice.claim?.uid !== uid) fail(GOLD_STATUS_MESSAGES[GOLD_INVOICE_STATUS.CLAIMED], 409, 'ALREADY_CLAIMED');
    return claimOutcome(await completeGoldClaim(database, { invoiceId, uid, now, hooks, owner: { uid } }), true);
  }
  const failure = statusFailure(status);
  if (failure) fail(GOLD_STATUS_MESSAGES[status] || GOLD_STATUS_MESSAGES.review, failure[0], failure[1]);
  if (!isInvoiceInScope(settings, invoice)) fail('Esta caja todavía no suma puntos con QR.', 409, 'OUT_OF_SCOPE');
  if (!(Number(invoice.points) >= 1)) fail('Esta factura no alcanza para sumar puntos.', 409, 'NO_POINTS');

  // Annulments are seen through the connector: refuse while it is not checking.
  const connector = (await database.ref(`${GOLD_PATHS.connectorState}/${String(invoice.branchId)}`).get()).val() || {};
  if (now - (Number(connector.lastStatusCheckAt) || 0) > settings.maxConnectorStalenessMinutes * 60 * 1000) {
    fail('No podemos confirmar la factura en este momento. Probá de nuevo en unos minutos.', 503, 'CONNECTOR_STALE');
  }

  const customer = invoiceCustomerCheck(invoice, storeUser);
  if (!customer.allowed) {
    await registerFailedAttempt(database, invoiceId, settings, now);
    fail('Esta factura está a nombre de otro cliente.', 403, 'WRONG_CUSTOMER');
  }

  const attemptId = crypto.randomUUID();
  const won = await registryRef(database, invoiceId).transaction((current) =>
    current
      ? confirmOnServer(current)
      : {
          invoiceId,
          uid,
          attemptId,
          purchaseKey: goldEarnKey(invoiceId),
          state: 'claiming',
          sicarCustomerUpdate: customer.bearer ? 'pending' : 'not_needed',
          createdAt: now,
          updatedAt: now,
        }
  );
  const entry = won.committed ? won.snapshot.val() : null;
  if (entry?.attemptId !== attemptId) {
    // The server confirmed an owner that is not this attempt.
    if (entry?.uid === uid) {
      return claimOutcome(await completeGoldClaim(database, { invoiceId, uid, now, hooks, owner: entry }), true);
    }
    fail(GOLD_STATUS_MESSAGES[GOLD_INVOICE_STATUS.CLAIMED], 409, 'ALREADY_CLAIMED');
  }

  if (!(await reserveDailySlot(database, { uid, now, settings }))) {
    // Give the invoice back: only this attempt's own registry entry is removed.
    await registryRef(database, invoiceId).transaction((current) => {
      if (current == null) return null;
      return current.attemptId === attemptId && current.state === 'claiming' ? null : undefined;
    });
    fail(`Llegaste al límite de ${settings.maxClaimsPerAccountPerDay} facturas por día.`, 429, 'DAILY_LIMIT');
  }
  await hooks.afterRegistry?.();

  return claimOutcome(
    await completeGoldClaim(database, { invoiceId, uid, now, hooks, owner: entry }),
    false
  );
};

// An annulment or full return that won the race turns the claim into the
// matching error; any points credited meanwhile were already taken back.
const claimOutcome = (result, resumed) => {
  if (result.status === 'claimed') return { ...result, resumed };
  const failure = statusFailure(result.status) || [409, 'IN_REVIEW'];
  return fail(GOLD_STATUS_MESSAGES[result.status] || GOLD_STATUS_MESSAGES.review, failure[0], failure[1]);
};

// Applies the annulment and every registered return to the customer's
// account. Idempotent: each adjustment has its own key.
export const reconcileInvoiceAdjustments = async (database, { invoiceId, uid, invoice, now = Date.now() }) => {
  const results = [];
  const docIds = Object.keys(invoice?.returns || {}).sort(
    (left, right) => (Number(invoice.returns[left]?.registeredAt) || 0) - (Number(invoice.returns[right]?.registeredAt) || 0) || left.localeCompare(right)
  );
  for (const docId of docIds) {
    const { targetPoints } = computeReturnTarget(invoice);
    results.push(
      await applyAccountDeduction(database, {
        uid,
        invoiceId,
        invoice,
        adjustmentKey: goldReturnKey(invoiceId, docId),
        compute: (record) => computeReturnDeduction(record, targetPoints),
        type: 'adjusted',
        note: 'Ajuste por devolución.',
        extra: { returnDocId: docId },
        now,
      })
    );
  }
  if (invoice?.status === GOLD_INVOICE_STATUS.VOIDED) {
    results.push(
      await applyAccountDeduction(database, {
        uid,
        invoiceId,
        invoice,
        adjustmentKey: goldReversalKey(invoiceId),
        compute: computeAnnulmentDeduction,
        type: 'reversed',
        note: 'Anulación de factura.',
        now,
      })
    );
  }
  return results.filter(Boolean);
};

const applyAccountDeduction = async (database, { uid, invoiceId, invoice, adjustmentKey, compute, type, note, extra, now }) => {
  const earnKey = goldEarnKey(invoiceId);
  let outcome = null;
  await database.ref(`${GOLD_PATHS.accounts}/${uid}`).transaction((account) => {
    outcome = null;
    if (account == null) return null;
    const record = account.earnedOrderPoints?.[earnKey];
    if (!record || record.adjustments?.[adjustmentKey]) return undefined;
    const result = applyInvoiceDeduction(account, { earnKey, adjustmentKey, points: compute(record), now });
    if (!result.changed) return undefined;
    outcome = result;
    return result.account;
  });
  if (!outcome) return null;
  if (outcome.deduction > 0) {
    await createOnce(
      database.ref(`${GOLD_PATHS.transactions}/${uid}/${adjustmentKey}`),
      transactionRecord({
        uid,
        invoiceId,
        invoice,
        type,
        points: outcome.deduction,
        signedPoints: -outcome.deduction,
        balanceBefore: outcome.balanceBefore,
        balanceAfter: outcome.balanceAfter,
        note,
        now,
        extra,
      })
    );
  }
  return { adjustmentKey, deduction: outcome.deduction, balanceAfter: outcome.balanceAfter };
};

const winnerOf = async (database, invoiceId) => String((await confirmedRegistry(database, invoiceId))?.uid || '');

// Annulment seen in SICAR. Before the claim the QR stops working; after it,
// everything still held for the invoice is taken back, even if that leaves
// the balance negative. The original earned movement is kept.
export const voidGoldInvoice = async (database, { invoiceId, now = Date.now(), source = 'connector' }) => {
  if (!isSafeInvoiceId(invoiceId)) fail('Factura invalida.', 400, 'INVALID_INVOICE');
  const result = await invoiceRef(database, invoiceId).transaction((invoice) => {
    if (invoice == null) return null;
    if (invoice.status === GOLD_INVOICE_STATUS.VOIDED) return undefined;
    return {
      ...invoice,
      status: GOLD_INVOICE_STATUS.VOIDED,
      voidedAt: now,
      statusHistory: { ...(invoice.statusHistory || {}), [`${now}_voided`]: { status: 'voided', at: now, source } },
    };
  });
  const invoice = result.snapshot.val();
  if (!invoice) fail('Factura no encontrada.', 404, 'NOT_FOUND');
  const uid = await winnerOf(database, invoiceId);
  const adjustments = uid ? await reconcileInvoiceAdjustments(database, { invoiceId, uid, invoice, now }) : [];
  if (uid) await registryRef(database, invoiceId).update({ state: 'voided', updatedAt: now });
  return { invoiceId, status: invoice.status, uid: uid || null, adjustments };
};

// A partial return registered in SICAR under its own document. The same
// document applied twice changes nothing.
export const applyGoldInvoiceReturn = async (database, { invoiceId, docId, eligibleAmount, now = Date.now() }) => {
  if (!isSafeInvoiceId(invoiceId)) fail('Factura invalida.', 400, 'INVALID_INVOICE');
  if (!isSafeReturnDocId(docId)) fail('Documento de devolución inválido.', 400, 'INVALID_RETURN_DOC');
  const amount = roundMoney(eligibleAmount);
  if (!(amount > 0)) fail('Monto de devolución inválido.', 400, 'INVALID_RETURN_AMOUNT');

  const result = await invoiceRef(database, invoiceId).transaction((invoice) => {
    if (invoice == null) return null;
    if (invoice.returns?.[docId]) return undefined;
    const next = {
      ...invoice,
      returns: { ...(invoice.returns || {}), [docId]: { eligibleAmount: amount, registeredAt: now } },
    };
    const target = computeReturnTarget(next);
    next.remainingEligibleAmount = target.remainingEligible;
    if (invoice.status !== GOLD_INVOICE_STATUS.CLAIMED) {
      // Before the claim the QR only gives what is left; a full return ends it.
      next.points = target.targetPoints;
      if (target.targetPoints === 0 && invoice.status === GOLD_INVOICE_STATUS.CLAIMABLE) {
        next.status = GOLD_INVOICE_STATUS.RETURNED;
        next.statusHistory = { ...(invoice.statusHistory || {}), [`${now}_returned`]: { status: 'returned', at: now } };
      }
    }
    return next;
  });
  const invoice = result.snapshot.val();
  if (!invoice) fail('Factura no encontrada.', 404, 'NOT_FOUND');
  const uid = await winnerOf(database, invoiceId);
  const adjustments = uid ? await reconcileInvoiceAdjustments(database, { invoiceId, uid, invoice, now }) : [];
  return {
    invoiceId,
    alreadyRegistered: !result.committed,
    status: invoice.status,
    points: Math.trunc(Number(invoice.points) || 0),
    remainingEligibleAmount: computeReturnTarget(invoice).remainingEligible,
    adjustments,
  };
};

// Completes claims left in 'claiming' by a cut connection. Indexed query on
// goldEarnRegistry.state, bounded by `limit`. With branchId (the SICAR
// connector of that branch) only that branch's invoices are touched.
export const repairStaleGoldClaims = async (
  database,
  { now = Date.now(), olderThanMs = 5 * 60 * 1000, limit = 20, branchId = '' } = {}
) => {
  const snapshot = await database.ref(GOLD_PATHS.registry).orderByChild('state').equalTo('claiming').limitToFirst(limit).get();
  const repaired = [];
  const pending = [];
  snapshot.forEach((child) => {
    const entry = child.val() || {};
    if (branchId && !String(entry.invoiceId || '').startsWith(`${branchId}_`)) return;
    if (now - (Number(entry.updatedAt) || 0) >= olderThanMs && entry.uid && isSafeInvoiceId(entry.invoiceId)) {
      pending.push(entry);
    }
  });
  for (const entry of pending) {
    repaired.push(await completeGoldClaim(database, { invoiceId: entry.invoiceId, uid: entry.uid, now }));
  }
  return repaired;
};
