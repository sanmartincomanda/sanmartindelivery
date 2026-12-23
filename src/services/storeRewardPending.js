// Miembro Gold: points of the customer's online orders that are not in the
// balance yet. The store only shows them; nothing here credits points.
// scripts/storeRewardsSync.mjs credits an order once it has left (Enviado or
// Entregado, isStoreRewardCreditReadyOrder) with its final total, so a
// customer cannot use an order's points in that same order.

import { isStoreRewardCreditReadyOrder } from './storeRewards.js';

// An order still pending after this long is stuck: the store does not promise
// its points (the team reviews it in Miembro Gold).
export const PENDING_ORDER_POINTS_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export const PENDING_ORDER_STAGE = Object.freeze({
  // Not sent or picked up yet.
  WAITING: 'waiting',
  // Already left; the points come with its final total.
  CREDITING: 'crediting',
});

const plain = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .toLowerCase();

const isCancelled = (order) => ['cancel', 'anulad'].some((word) => plain(order?.estado).includes(word));

const isPickup = (order) => ['pickup', 'retiro', 'recoger']
  .some((word) => plain(order?.fulfillmentType || order?.fulfillmentLabel || order?.tipoEntrega).includes(word));

const placedAtOf = (order) => {
  const value = Number(order?.timestamp ?? order?.timestampIngresoMs ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

const defaultCode = (order) => String(order?.orderNumber || order?.displayId || '').trim().toUpperCase()
  || (Number(order?.id) > 0 ? `#${Number(order.id)}` : 'en línea');

// The customer's orders whose points are still on the way, oldest first.
export const getPendingOrderPoints = (orders = [], { now = Date.now(), formatCode = defaultCode } = {}) =>
  (Array.isArray(orders) ? orders : [])
    .filter((order) => {
      const rewardPoints = order?.rewardPoints || {};
      const placedAt = placedAtOf(order);
      return (
        plain(rewardPoints.status) === 'pending' &&
        rewardPoints.awarded !== true &&
        Math.floor(Number(rewardPoints.estimatedPoints) || 0) > 0 &&
        !isCancelled(order) &&
        placedAt > 0 &&
        now - placedAt <= PENDING_ORDER_POINTS_MAX_AGE_MS
      );
    })
    .map((order) => ({
      orderKey: String(order.firebaseKey || order.key || '').trim(),
      code: formatCode(order),
      points: Math.floor(Number(order.rewardPoints.estimatedPoints)),
      pickup: isPickup(order),
      stage: isStoreRewardCreditReadyOrder(order) ? PENDING_ORDER_STAGE.CREDITING : PENDING_ORDER_STAGE.WAITING,
      placedAt: placedAtOf(order),
    }))
    .sort((left, right) => left.placedAt - right.placedAt);

export const sumPendingOrderPoints = (pending = []) =>
  (Array.isArray(pending) ? pending : []).reduce((total, item) => total + (Number(item?.points) || 0), 0);

// When an order's points get added, under its "Pedido GR-…" line.
export const describePendingOrderTiming = ({ pickup = false, stage = PENDING_ORDER_STAGE.WAITING } = {}) => {
  if (stage === PENDING_ORDER_STAGE.CREDITING) return 'Ya salió: se suman al confirmarse su total';
  return pickup ? 'Se suman cuando lo retirés' : 'Se suman cuando salga a entrega';
};

const isRedeemableReward = (reward) =>
  Boolean(reward?.id) && reward.active !== false && reward.available !== false && reward.deleted !== true;

// Checkout: the first reward that this purchase's points reach, counting the
// orders already on the way, or null. A reward the balance or the pending
// orders already reach is not "reached with this purchase".
export const findRewardReachedByPurchase = (rewards = [], balance = 0, pending = [], purchasePoints = 0) => {
  const before = Math.trunc(Number(balance) || 0) + sumPendingOrderPoints(pending);
  const after = before + Math.max(0, Math.floor(Number(purchasePoints) || 0));
  return (Array.isArray(rewards) ? rewards : [])
    .filter(isRedeemableReward)
    .map((reward) => ({ reward, required: Math.trunc(Number(reward.pointsRequired) || 0) }))
    .filter(({ required }) => required > 0 && before < required && required <= after)
    .sort((left, right) => left.required - right.required)[0]?.reward || null;
};

// The pending order after which the balance reaches `pointsRequired`, or null
// when the balance already reaches it or the pending points do not.
export const pendingOrderThatReaches = (pointsRequired = 0, balance = 0, pending = []) => {
  const required = Math.trunc(Number(pointsRequired) || 0);
  let total = Math.trunc(Number(balance) || 0);
  if (required <= 0 || total >= required) return null;
  for (const item of Array.isArray(pending) ? pending : []) {
    total += Number(item?.points) || 0;
    if (total >= required) return item;
  }
  return null;
};

// What a reward card says when a pending order will reach it.
export const describeRewardReachedByOrder = (item) => {
  if (!item) return '';
  if (item.stage === PENDING_ORDER_STAGE.CREDITING) {
    return `Lo podés canjear cuando se sumen los puntos de tu pedido ${item.code}`;
  }
  return item.pickup
    ? `Lo podés canjear cuando retirés tu pedido ${item.code}`
    : `Lo podés canjear cuando salga tu pedido ${item.code}`;
};

// Checkout: when this order's points get added and where they take the customer.
export const describeCheckoutPoints = ({ points = 0, pickup = false, reachedReward = null } = {}) => {
  const estimate = Math.max(0, Math.floor(Number(points) || 0));
  if (estimate <= 0) return { headline: '', timing: '', reach: '' };
  return {
    headline: `Unos ${estimate} puntos con esta compra.`,
    timing: `${pickup ? 'Se suman cuando retirés tu pedido' : 'Se suman cuando tu pedido salga a entrega'} y podés canjearlos desde tu próximo pedido.`,
    reach: reachedReward?.name ? `Con esta compra llegarías a ${reachedReward.name}.` : '',
  };
};

// Order confirmation: the points the new order will add, and when.
export const describeOrderPlacedPoints = ({ points = 0, pickup = false } = {}) => {
  const estimate = Math.max(0, Math.floor(Number(points) || 0));
  if (estimate <= 0) return '';
  return `${pickup ? 'Cuando retirés tu pedido' : 'Cuando tu pedido salga'}, sumás unos ${estimate} puntos Miembro Gold.`;
};
