import {
  get,
  onChildAdded,
  onChildChanged,
  onValue,
  orderByKey,
  orderByChild,
  query,
  ref,
  runTransaction,
  startAt,
  update,
} from 'firebase/database';
import {
  applyStoreRewardEarnedPoints,
  calculateEarnedRewardPoints,
  isStoreRewardCreditReadyOrder,
  linkRewardReservationToOrder,
  normalizeStoreRewardSettings,
  releaseStoreRewardReservation,
  resolveStoreRewardOrderFinalAmount,
  seedDefaultStoreRewardsProgramIfEmpty,
  settleStoreRewardReservation,
  reverseStoreRewardEarnedPoints,
  STORE_ORDER_REWARD_REDEMPTIONS_PATH,
  STORE_REWARD_SETTINGS_PATH,
} from '../src/services/storeRewards.js';
import {
  getOrderHistoryRetentionStartDate,
  ORDER_HISTORY_CLOUD_PATH,
  ORDER_HISTORY_RETENTION_DAYS,
} from '../src/services/orderArchive.js';
import {
  ensureAuthenticatedFirebaseSession,
  getAuthenticatedFirebaseDatabase,
} from './firebaseScriptAuth.mjs';
import { auditStoreRewardReservations } from './storeRewardReservationAudit.mjs';
import { GOLD_PATHS, normalizeGoldInvoiceSettings } from '../src/services/goldInvoiceCore.js';
import {
  goldOrderPurchaseKey,
  isGoldOnlineOrder,
  isSafeOrderKey,
  readOnlineGoldBasis,
} from '../src/services/goldOnlineRewards.js';

const STORE_CHANNEL = 'tienda_virtual';
const STORE_ORDERS_PATH = 'orders';
const ORDER_LOOKBACK_DAYS = 60;
const DATE_WATCH_INTERVAL_MS = 60 * 1000;
const HOLD_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const HISTORY_RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const GOLD_SETTINGS_CACHE_MS = 60 * 1000;
// Set on an order whose online points went to the in-store QR of the same purchase.
const ALREADY_EARNED_IN_STORE = 'already_earned_in_store';

const isPermissionDenied = (error) => /permission[_ ]denied/i.test(String(error?.code || error?.message || error || ''));

const normalizeText = (value = '') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const isCanceledStoreOrder = (order = {}) => {
  const normalized = normalizeText(order?.estado || 'pendiente');
  return normalized.includes('cancel') || normalized.includes('anulad');
};

const isDeliveredStoreOrder = (order = {}) => normalizeText(order?.estado || '').includes('entregado');

const isStoreOrder = (order = {}) =>
  String(order?.canal || '').trim() === STORE_CHANNEL && String(order?.storeUserKey || '').trim();

const formatDateKey = (date = new Date()) => {
  const safeDate = date instanceof Date ? new Date(date.getTime()) : new Date(date);
  const year = safeDate.getFullYear();
  const month = String(safeDate.getMonth() + 1).padStart(2, '0');
  const day = String(safeDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getWatchStartDate = (daysBack = ORDER_LOOKBACK_DAYS) => {
  const baseDate = new Date();
  baseDate.setHours(0, 0, 0, 0);
  baseDate.setDate(baseDate.getDate() - Math.max(1, Number(daysBack || ORDER_LOOKBACK_DAYS)));
  return formatDateKey(baseDate);
};

const buildRewardRedemptionRecord = (orderKey, order = {}) => ({
  orderKey,
  orderNumber: Number(order?.id || 0),
  fecha: String(order?.fecha || '').trim(),
  customerId: String(order?.storeUserKey || '').trim(),
  customerName: String(order?.cliente || '').trim(),
  rewardRedemption: order?.rewardRedemption || null,
  updatedAt: Date.now(),
});

export function createStoreRewardsSyncManager({
  onArchivedOrderUpdated,
  databaseInstance = getAuthenticatedFirebaseDatabase(),
  authenticate = ensureAuthenticatedFirebaseSession,
  // Tests pass a fixed clock; otherwise the PC clock corrected by Firebase's
  // server offset, because the SICAR PC clock may be wrong (plan, section 14).
  clock = null,
} = {}) {
  const database = databaseInstance;
  const state = {
    listening: false,
    currentStartDate: '',
    processedCount: 0,
    lastProcessedOrderKey: '',
    lastEarnedAt: '',
    lastRedeemedAt: '',
    lastRefundAt: '',
    lastError: '',
    lastSyncAt: '',
    lastHoldCleanupAt: '',
    lastReleasedHolds: 0,
    reservationSafetyVersion: '2026-10-15-archive-safe',
    orphanRefundPolicy: 'confirmed_cancellation_only',
    lastProtectedHolds: 0,
    lastHoldReviewCount: 0,
    lastHoldReview: [],
    reconcilingHistory: false,
    lastHistoryReconcileAt: '',
    lastHistoryCandidateCount: 0,
    lastHistoryRepairedCount: 0,
    lastHistoryRepairs: [],
    goldSettingsError: '',
    goldActivationAt: 0,
  };

  let unsubscribeAdded = null;
  let unsubscribeChanged = null;
  let dateTimer = null;
  let holdCleanupTimer = null;
  let historyReconcileTimer = null;
  const runningOrders = new Map();
  const holdReviewCache = new Map();

  const handleSyncError = (error) => {
    state.lastError = String(error?.message || error || 'No se pudo sincronizar Club San Martin.');
  };

  const clearListeners = () => {
    if (typeof unsubscribeAdded === 'function') {
      unsubscribeAdded();
      unsubscribeAdded = null;
    }

    if (typeof unsubscribeChanged === 'function') {
      unsubscribeChanged();
      unsubscribeChanged = null;
    }
  };

  const loadRewardSettings = async () => {
    const snapshot = await get(ref(database, STORE_REWARD_SETTINGS_PATH));
    return normalizeStoreRewardSettings(snapshot.val());
  };

  let serverOffsetMs = 0;
  let unsubscribeServerOffset = null;
  const serverNow = () => {
    if (typeof clock === 'function') return Number(clock());
    if (!unsubscribeServerOffset) {
      unsubscribeServerOffset = onValue(
        ref(database, '.info/serverTimeOffset'),
        (snapshot) => {
          serverOffsetMs = Number(snapshot.val()) || 0;
        },
        () => {}
      );
    }
    return Date.now() + serverOffsetMs;
  };

  // Miembro Gold settings, for activationAt. Until the Gold rules are deployed
  // this account cannot read them: online orders then keep today's rules and
  // the bridge status shows goldSettingsError. Any other error stops the sync
  // (it is retried), so a passing failure never credits with the wrong formula.
  let goldSettingsCache = { at: 0, value: null };
  const loadGoldSettings = async () => {
    const startedAt = Date.now();
    if (goldSettingsCache.value && startedAt - goldSettingsCache.at < GOLD_SETTINGS_CACHE_MS) {
      return goldSettingsCache.value;
    }
    let value;
    try {
      value = normalizeGoldInvoiceSettings((await get(ref(database, GOLD_PATHS.settings))).val());
      state.goldSettingsError = '';
    } catch (error) {
      if (!isPermissionDenied(error)) throw error;
      state.goldSettingsError = String(error?.message || error);
      value = normalizeGoldInvoiceSettings(null);
    }
    state.goldActivationAt = value.activationAt;
    goldSettingsCache = { at: startedAt, value };
    return value;
  };

  // One purchase earns once (plan, section 7). The order takes
  // goldEarnRegistry/order_{orderKey} before crediting; an in-store invoice
  // linked to the order takes the same entry from the gold-invoice function.
  // A transaction that starts from an empty cache always asks the server, so
  // only a value the server holds can make it stop.
  const claimOnlinePurchase = async ({ orderKey, userKey, now }) => {
    const purchaseKey = goldOrderPurchaseKey(orderKey);
    const result = await runTransaction(ref(database, `${GOLD_PATHS.registry}/${purchaseKey}`), (current) => {
      if (current == null) {
        return {
          purchaseKey,
          orderKey,
          uid: userKey,
          source: 'online',
          state: 'crediting',
          createdAt: now,
          updatedAt: now,
        };
      }
      return undefined;
    });
    const entry = result.snapshot.val() || {};
    return { ours: entry.source === 'online', entry };
  };

  const markOnlinePurchase = async (orderKey, patch) => {
    try {
      await update(ref(database, `${GOLD_PATHS.registry}/${goldOrderPurchaseKey(orderKey)}`), patch);
    } catch (error) {
      // The account already holds the truth; the registry state is for audits.
      state.lastError = `Registro Gold del pedido ${orderKey}: ${String(error?.message || error)}`;
    }
  };

  const syncOrderRewards = async (orderKey, order = {}, sourcePath = STORE_ORDERS_PATH) => {
    await authenticate();

    if (!isStoreOrder(order) || !orderKey) {
      return;
    }

    const settings = await loadRewardSettings();
    const cleanUserKey = String(order.storeUserKey || '').trim();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const rootUpdates = {};
    const archivedOrderPatch = {};
    let rewardRecordUpdated = false;
    let rewardPointsUpdated = false;

    if (order.rewardRedemption?.reservationId) {
      const reservationId = String(order.rewardRedemption.reservationId || '').trim();
      if (!['redeemed', 'refunded'].includes(order.rewardRedemption.status)) {
        const link = await linkRewardReservationToOrder({
          userKey: cleanUserKey, reservationId, orderKey,
          orderNumber: order.id, orderDate: order.fecha, databaseInstance: database,
        });
        if (link.reason === 'order_mismatch') {
          throw new Error(`El canje del pedido ${orderKey} ya pertenece a otro pedido. Requiere revision.`);
        }
      }

      if (isCanceledStoreOrder(order) && order.rewardRedemption.status !== 'refunded') {
        const refundResult = await releaseStoreRewardReservation({
          userKey: cleanUserKey,
          reservationId,
          orderKey,
          note: 'Puntos devueltos porque el pedido fue cancelado.',
          databaseInstance: database,
        });

        if (refundResult.restored || refundResult.reason === 'already_released') {
          rootUpdates[`${sourcePath}/${orderKey}/rewardRedemption`] = {
            ...(order.rewardRedemption || {}),
            status: 'refunded',
            refundedAt: nowIso,
            refundedPoints: Number(refundResult.refundedPoints || 0),
          };
          archivedOrderPatch.rewardRedemption = rootUpdates[`${sourcePath}/${orderKey}/rewardRedemption`];
          rootUpdates[`${STORE_ORDER_REWARD_REDEMPTIONS_PATH}/${orderKey}`] = {
            ...buildRewardRedemptionRecord(orderKey, order),
            rewardRedemption: {
              ...(order.rewardRedemption || {}),
              status: 'refunded',
              refundedAt: nowIso,
              refundedPoints: Number(refundResult.refundedPoints || 0),
            },
          };
          rewardRecordUpdated = true;
          state.lastRefundAt = nowIso;
        }
      } else if (isDeliveredStoreOrder(order) && order.rewardRedemption.status !== 'redeemed') {
        const settleResult = await settleStoreRewardReservation({
          userKey: cleanUserKey,
          reservationId,
          orderKey,
          note: 'Premio confirmado en pedido entregado.',
          databaseInstance: database,
        });

        if (settleResult.settled || settleResult.reason === 'already_settled') {
          rootUpdates[`${sourcePath}/${orderKey}/rewardRedemption`] = {
            ...(order.rewardRedemption || {}),
            status: 'redeemed',
            settledAt: nowIso,
            redeemedPoints: Number(settleResult.redeemedPoints || order.rewardRedemption.pointsRedeemed || 0),
          };
          archivedOrderPatch.rewardRedemption = rootUpdates[`${sourcePath}/${orderKey}/rewardRedemption`];
          rootUpdates[`${STORE_ORDER_REWARD_REDEMPTIONS_PATH}/${orderKey}`] = {
            ...buildRewardRedemptionRecord(orderKey, order),
            rewardRedemption: {
              ...(order.rewardRedemption || {}),
              status: 'redeemed',
              settledAt: nowIso,
              redeemedPoints: Number(settleResult.redeemedPoints || order.rewardRedemption.pointsRedeemed || 0),
            },
          };
          rewardRecordUpdated = true;
          state.lastRedeemedAt = nowIso;
        }
      }
    }

    const rewardStatus = String(order.rewardPoints?.status || '').trim().toLowerCase();
    const earnedInStore = rewardStatus === ALREADY_EARNED_IN_STORE;
    if (isStoreRewardCreditReadyOrder(order) && !isCanceledStoreOrder(order)) {
      // Orders placed from the Miembro Gold activation: formula 2 on the
      // IVA-free basis that the quote sync stored with the final quote.
      const goldOrder =
        settings.enabled === true &&
        order.totalAproximado === false &&
        order.rewardPoints?.awarded !== true &&
        !earnedInStore &&
        isSafeOrderKey(orderKey) &&
        isGoldOnlineOrder(order, await loadGoldSettings());
      const goldBasis = goldOrder ? readOnlineGoldBasis(order) : null;
      const finalAmount = goldOrder ? Number(goldBasis?.eligibleAmount || 0) : resolveStoreRewardOrderFinalAmount(order);
      const goldDetails = goldOrder ? { formulaVersion: Number(goldBasis?.formulaVersion || 2) } : {};
      const shouldCredit =
        settings.enabled === true &&
        Number(finalAmount || 0) > 0 &&
        order.totalAproximado === false &&
        order.rewardPoints?.awarded !== true &&
        !earnedInStore;

      if (goldOrder && !goldBasis) {
        // Never credit a formula 2 order with the old base: wait for the quote
        // sync of its branch to store the basis (the order then changes again).
        if (order.rewardPoints?.waitingFor !== 'gold_basis') {
          rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
            ...(order.rewardPoints || {}),
            status: 'pending',
            waitingFor: 'gold_basis',
            formulaVersion: 2,
            updatedAt: nowIso,
          };
          archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
          rewardPointsUpdated = true;
        }
      } else if (shouldCredit) {
        const earnedPoints = calculateEarnedRewardPoints(finalAmount, settings);
        const creditTime = serverNow();
        const purchase = goldOrder && earnedPoints > 0
          ? await claimOnlinePurchase({ orderKey, userKey: cleanUserKey, now: creditTime })
          : { ours: true };
        if (!purchase.ours) {
          // An in-store invoice of this purchase already earned the points.
          rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
            ...(order.rewardPoints || {}),
            ...goldDetails,
            status: ALREADY_EARNED_IN_STORE,
            awarded: false,
            reversed: false,
            points: 0,
            basedOnTotal: Number(finalAmount || 0),
            invoiceId: String(purchase.entry?.invoiceId || ''),
            waitingFor: null,
            updatedAt: nowIso,
          };
          archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
          rewardPointsUpdated = true;
        } else if (earnedPoints > 0) {
          const earnedResult = await applyStoreRewardEarnedPoints({
            userKey: cleanUserKey,
            orderKey,
            points: earnedPoints,
            note: 'Puntos acreditados al enviar el pedido con total final actualizado.',
            databaseInstance: database,
            now: creditTime,
            details: goldOrder ? { ...goldDetails, eligibleAmount: finalAmount } : {},
          });

          if (earnedResult.applied || earnedResult.reason === 'already_applied') {
            const creditedPoints = Number(earnedResult.points || earnedPoints);
            if (goldOrder) {
              await markOnlinePurchase(orderKey, { state: 'credited', points: creditedPoints, updatedAt: creditTime });
            }
            rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
              ...(order.rewardPoints || {}),
              ...goldDetails,
              status: 'awarded',
              awarded: true,
              reversed: false,
              points: creditedPoints,
              basedOnTotal: Number(finalAmount || 0),
              transactionKey: earnedResult.transactionKey,
              waitingFor: null,
              awardedAt: nowIso,
              updatedAt: nowIso,
            };
            archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
            rewardPointsUpdated = true;
            state.lastEarnedAt = nowIso;
          }
        } else {
          rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
            ...(order.rewardPoints || {}),
            ...goldDetails,
            status: 'not_eligible',
            awarded: false,
            reversed: false,
            points: 0,
            basedOnTotal: Number(finalAmount || 0),
            waitingFor: null,
            updatedAt: nowIso,
          };
          archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
          rewardPointsUpdated = true;
        }
      } else if (
        settings.enabled !== true &&
        order.rewardPoints?.awarded !== true &&
        String(order.rewardPoints?.status || '').trim().toLowerCase() === 'pending'
      ) {
        rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
          ...(order.rewardPoints || {}),
          status: 'program_disabled',
          awarded: false,
          reversed: false,
          points: 0,
          basedOnTotal: Number(finalAmount || 0),
          updatedAt: nowIso,
        };
        archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
        rewardPointsUpdated = true;
      }
    } else if (isCanceledStoreOrder(order) && order.rewardPoints?.awarded === true && order.rewardPoints?.reversed !== true) {
      const reverseResult = await reverseStoreRewardEarnedPoints({
        userKey: cleanUserKey,
        orderKey,
        note: 'Puntos revertidos por pedido cancelado.',
        databaseInstance: database,
      });

      if (reverseResult.reversed) {
        if (reverseResult.allowsNegative && isSafeOrderKey(orderKey)) {
          // The purchase stays registered: a linked invoice must not earn it again.
          await markOnlinePurchase(orderKey, { state: 'reversed', updatedAt: serverNow() });
        }
        rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`] = {
          ...(order.rewardPoints || {}),
          status: 'reversed',
          reversed: true,
          reversedAt: nowIso,
          reversedPoints: Number(reverseResult.points || 0),
          updatedAt: nowIso,
        };
        archivedOrderPatch.rewardPoints = rootUpdates[`${sourcePath}/${orderKey}/rewardPoints`];
        rewardPointsUpdated = true;
      }
    }

    if (Object.keys(rootUpdates).length > 0) {
      await update(ref(database), rootUpdates);
      if (sourcePath !== STORE_ORDERS_PATH && Object.keys(archivedOrderPatch).length > 0) {
        await Promise.resolve(
          onArchivedOrderUpdated?.({
            orderKey,
            orderDate: order?.fecha,
            patch: archivedOrderPatch,
          })
        ).catch(() => {});
      }
    }

    if (rewardRecordUpdated || rewardPointsUpdated) {
      state.lastSyncAt = nowIso;
      state.lastProcessedOrderKey = orderKey;
      state.processedCount += 1;
      state.lastError = '';
    }

    return {
      updated: rewardRecordUpdated || rewardPointsUpdated,
      points: Number(archivedOrderPatch.rewardPoints?.points || 0),
      status: String(archivedOrderPatch.rewardPoints?.status || ''),
    };
  };

  const shouldReconcileArchivedOrder = (order = {}) => {
    if (!isStoreOrder(order)) {
      return false;
    }

    const redemptionStatus = String(order?.rewardRedemption?.status || '').trim().toLowerCase();
    if (
      order?.rewardRedemption?.reservationId &&
      !['redeemed', 'refunded'].includes(redemptionStatus) &&
      (isDeliveredStoreOrder(order) || isCanceledStoreOrder(order))
    ) {
      return true;
    }

    if (isStoreRewardCreditReadyOrder(order) && !isCanceledStoreOrder(order)) {
      const rewardStatus = String(order?.rewardPoints?.status || '').trim().toLowerCase();
      if (rewardStatus === ALREADY_EARNED_IN_STORE) {
        return false;
      }
      const hasPendingRewardIntent =
        rewardStatus === 'pending' || Number(order?.rewardPoints?.estimatedPoints || 0) > 0;
      return (
        hasPendingRewardIntent &&
        order.totalAproximado === false &&
        resolveStoreRewardOrderFinalAmount(order) > 0 &&
        order.rewardPoints?.awarded !== true
      );
    }

    if (isCanceledStoreOrder(order) && order.rewardPoints?.awarded === true) {
      return order.rewardPoints?.reversed !== true;
    }

    return false;
  };

  const reconcileArchivedRewards = async () => {
    if (state.reconcilingHistory) {
      return {
        ok: true,
        skipped: true,
        candidateCount: state.lastHistoryCandidateCount,
        repairedCount: state.lastHistoryRepairedCount,
      };
    }

    await authenticate();
    state.reconcilingHistory = true;

    try {
      const startDate = getOrderHistoryRetentionStartDate(new Date(), ORDER_HISTORY_RETENTION_DAYS);
      const snapshot = await get(
        query(ref(database, ORDER_HISTORY_CLOUD_PATH), orderByKey(), startAt(startDate))
      );
      const candidates = [];

      Object.entries(snapshot.val() || {}).forEach(([dateKey, orders]) => {
        Object.entries(orders || {}).forEach(([orderKey, order]) => {
          if (shouldReconcileArchivedOrder(order)) {
            candidates.push({ dateKey, orderKey, order });
          }
        });
      });

      const repairs = [];
      for (const candidate of candidates) {
        const result = await syncOrderRewards(
          candidate.orderKey,
          candidate.order,
          `${ORDER_HISTORY_CLOUD_PATH}/${candidate.dateKey}`
        );
        if (result?.updated) {
          repairs.push({
            orderKey: candidate.orderKey,
            orderNumber: Number(candidate.order?.id || 0),
            customerName: String(candidate.order?.cliente || '').trim(),
            points: Number(result.points || 0),
            status: result.status,
          });
        }
      }

      state.lastHistoryReconcileAt = new Date().toISOString();
      state.lastHistoryCandidateCount = candidates.length;
      state.lastHistoryRepairedCount = repairs.length;
      state.lastHistoryRepairs = repairs.slice(-25);
      state.lastError = '';

      return {
        ok: true,
        startDate,
        candidateCount: candidates.length,
        repairedCount: repairs.length,
        candidates: candidates.slice(0, 50).map(({ orderKey, order }) => ({
          orderKey,
          orderNumber: Number(order?.id || 0),
          customerName: String(order?.cliente || '').trim(),
          status: String(order?.estado || '').trim(),
          rewardStatus: String(order?.rewardPoints?.status || '').trim(),
          rewardAwarded: order?.rewardPoints?.awarded === true,
          rewardReversed: order?.rewardPoints?.reversed === true,
          redemptionStatus: String(order?.rewardRedemption?.status || '').trim(),
        })),
        repairs,
      };
    } catch (error) {
      handleSyncError(error);
      throw error;
    } finally {
      state.reconcilingHistory = false;
    }
  };

  const queueOrderSync = (snapshot) => {
    const orderKey = String(snapshot?.key || '').trim();
    const order = snapshot?.val() || {};

    if (!orderKey || !isStoreOrder(order)) {
      return;
    }

    if (runningOrders.has(orderKey)) {
      return;
    }

    const syncPromise = syncOrderRewards(orderKey, order)
      .catch(handleSyncError)
      .finally(() => {
        runningOrders.delete(orderKey);
      });

    runningOrders.set(orderKey, syncPromise);
  };

  const cleanupOrphanedReservations = async () => {
    await authenticate();
    const audit = await auditStoreRewardReservations({
      databaseInstance: database, startDate: state.currentStartDate || getWatchStartDate(),
      reviewCache: holdReviewCache,
    });
    state.lastHoldCleanupAt = new Date().toISOString();
    state.lastReleasedHolds = audit.released;
    state.lastProtectedHolds = audit.protected;
    state.lastHoldReviewCount = audit.reviewCount;
    state.lastHoldReview = audit.review;
    return audit;
  };

  const subscribeOrders = () => {
    const nextStartDate = getWatchStartDate();
    if (state.currentStartDate === nextStartDate && unsubscribeAdded && unsubscribeChanged) {
      return;
    }

    clearListeners();
    state.currentStartDate = nextStartDate;

    const recentOrdersQuery = query(
      ref(database, STORE_ORDERS_PATH),
      orderByChild('fecha'),
      startAt(nextStartDate)
    );

    unsubscribeAdded = onChildAdded(recentOrdersQuery, queueOrderSync, handleSyncError);
    unsubscribeChanged = onChildChanged(recentOrdersQuery, queueOrderSync, handleSyncError);
  };

  const scheduleDateWatcher = () => {
    if (!state.listening) {
      return;
    }

    if (dateTimer) {
      clearTimeout(dateTimer);
    }

    dateTimer = setTimeout(() => {
      subscribeOrders();
      scheduleDateWatcher();
    }, DATE_WATCH_INTERVAL_MS);
  };

  const scheduleHoldCleanup = () => {
    if (!state.listening) {
      return;
    }

    if (holdCleanupTimer) {
      clearTimeout(holdCleanupTimer);
    }

    holdCleanupTimer = setTimeout(() => {
      cleanupOrphanedReservations()
        .catch(handleSyncError)
        .finally(() => {
          scheduleHoldCleanup();
        });
    }, HOLD_CLEANUP_INTERVAL_MS);
  };

  const scheduleHistoryReconcile = () => {
    if (!state.listening) {
      return;
    }

    if (historyReconcileTimer) {
      clearTimeout(historyReconcileTimer);
    }

    historyReconcileTimer = setTimeout(() => {
      reconcileArchivedRewards()
        .catch(handleSyncError)
        .finally(scheduleHistoryReconcile);
    }, HISTORY_RECONCILE_INTERVAL_MS);
  };

  const initAutoSync = async () => {
    if (state.listening) {
      return;
    }

    await authenticate();
    await seedDefaultStoreRewardsProgramIfEmpty({ databaseInstance: database });
    state.listening = true;
    subscribeOrders();
    scheduleDateWatcher();
    await reconcileArchivedRewards();
    scheduleHistoryReconcile();
    cleanupOrphanedReservations().catch(handleSyncError).finally(() => {
      scheduleHoldCleanup();
    });
  };

  const stopAutoSync = () => {
    state.listening = false;
    clearListeners();

    if (typeof unsubscribeServerOffset === 'function') {
      unsubscribeServerOffset();
      unsubscribeServerOffset = null;
    }

    if (dateTimer) {
      clearTimeout(dateTimer);
      dateTimer = null;
    }

    if (holdCleanupTimer) {
      clearTimeout(holdCleanupTimer);
      holdCleanupTimer = null;
    }

    if (historyReconcileTimer) {
      clearTimeout(historyReconcileTimer);
      historyReconcileTimer = null;
    }
  };

  return {
    state,
    initAutoSync,
    reconcileArchivedRewards,
    syncOrderRewards,
    auditReservations: cleanupOrphanedReservations,
    stopAutoSync,
  };
}
