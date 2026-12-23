// Miembro Gold: points on the way from online orders, as the store shows them.
//   npm run test:store-reward-pending
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PENDING_ORDER_POINTS_MAX_AGE_MS,
  PENDING_ORDER_STAGE,
  describeCheckoutPoints,
  describeOrderPlacedPoints,
  describePendingOrderTiming,
  describeRewardReachedByOrder,
  findRewardReachedByPurchase,
  getPendingOrderPoints,
  pendingOrderThatReaches,
  sumPendingOrderPoints,
} from '../src/services/storeRewardPending.js';

const NOW = Date.UTC(2026, 11, 23, 18, 0, 0);
const HOUR = 60 * 60 * 1000;
const order = (code, patch = {}) => ({
  firebaseKey: `2026-12-23-${code}`,
  orderNumber: code,
  estado: 'Pendiente',
  fecha: '2026-12-23',
  timestamp: NOW - HOUR,
  fulfillmentType: 'delivery',
  rewardPoints: { status: 'pending', estimatedPoints: 26 },
  ...patch,
});

test('only orders whose points are still on the way count, oldest first', () => {
  const orders = [
    order('GR-010', { timestamp: NOW - 2 * HOUR }),
    order('GR-011', { estado: 'Preparado', timestamp: NOW - 3 * HOUR, rewardPoints: { status: 'pending', estimatedPoints: 40.9 } }),
    order('GR-012', { estado: 'Enviado' }),
    order('GR-013', { fulfillmentType: 'pickup' }),
    // Not on the way:
    order('GR-020', { rewardPoints: { status: 'awarded', awarded: true, points: 26, estimatedPoints: 26 } }),
    order('GR-021', { estado: 'Cancelado' }),
    order('GR-022', { estado: 'Anulado' }),
    order('GR-023', { rewardPoints: { status: 'not_eligible', estimatedPoints: 26 } }),
    order('GR-024', { rewardPoints: { status: 'already_earned_in_store', estimatedPoints: 26 } }),
    order('GR-025', { rewardPoints: { status: 'pending', estimatedPoints: 0 } }),
    order('GR-026', { rewardPoints: { status: 'pending', awarded: true, estimatedPoints: 26 } }),
    order('GR-027', { rewardPoints: undefined }),
    order('GR-028', { timestamp: NOW - PENDING_ORDER_POINTS_MAX_AGE_MS - 1 }),
    order('GR-029', { timestamp: 0 }),
    order('GR-030', { rewardPoints: { status: 'program_disabled', estimatedPoints: 26 } }),
  ];
  const pending = getPendingOrderPoints(orders, { now: NOW });
  assert.deepEqual(pending.map((item) => item.code), ['GR-011', 'GR-010', 'GR-012', 'GR-013']);
  assert.deepEqual(pending.map((item) => item.points), [40, 26, 26, 26]);
  assert.deepEqual(pending.map((item) => item.stage), [
    PENDING_ORDER_STAGE.WAITING, PENDING_ORDER_STAGE.WAITING, PENDING_ORDER_STAGE.CREDITING, PENDING_ORDER_STAGE.WAITING,
  ]);
  assert.deepEqual(pending.map((item) => item.pickup), [false, false, false, true]);
  assert.equal(pending[0].orderKey, '2026-12-23-GR-011');
  assert.equal(sumPendingOrderPoints(pending), 118);
  assert.equal(sumPendingOrderPoints([]), 0);
  assert.deepEqual(getPendingOrderPoints(null, { now: NOW }), []);
  // An order at the age limit still counts.
  assert.equal(getPendingOrderPoints([order('GR-031', { timestamp: NOW - PENDING_ORDER_POINTS_MAX_AGE_MS })], { now: NOW }).length, 1);
  // Delivered but not credited yet: on the way, already left.
  assert.equal(getPendingOrderPoints([order('GR-032', { estado: 'Entregado' })], { now: NOW })[0].stage, PENDING_ORDER_STAGE.CREDITING);
  // The store's own order code format can be used.
  assert.equal(getPendingOrderPoints([order('GR-033')], { now: NOW, formatCode: () => 'X-1' })[0].code, 'X-1');
  assert.equal(getPendingOrderPoints([order('', { id: 7 })], { now: NOW })[0].code, '#7');
});

test('when the points of a pending order get added, in plain words', () => {
  assert.equal(describePendingOrderTiming({ pickup: false, stage: 'waiting' }), 'Se suman cuando salga a entrega');
  assert.equal(describePendingOrderTiming({ pickup: true, stage: 'waiting' }), 'Se suman cuando lo retirés');
  assert.equal(describePendingOrderTiming({ pickup: true, stage: 'crediting' }), 'Ya salió: se suman al confirmarse su total');
});

const rewards = [
  { id: 'r300', name: 'Premio 300', pointsRequired: 300, active: true, available: true },
  { id: 'r100', name: 'Premio 100', pointsRequired: 100, active: true, available: true },
  { id: 'r120-off', name: 'Agotado', pointsRequired: 120, active: true, available: false },
  { id: 'r110-inactive', name: 'Inactivo', pointsRequired: 110, active: false },
  { id: 'r105-deleted', name: 'Borrado', pointsRequired: 105, deleted: true },
  { id: 'r150', name: 'Premio 150', pointsRequired: 150 },
];

test('checkout: the first reward this purchase reaches, after the orders on the way', () => {
  const pending = [{ code: 'GR-1', points: 30 }];
  assert.equal(findRewardReachedByPurchase(rewards, 50, pending, 26)?.id, 'r100');
  assert.equal(findRewardReachedByPurchase(rewards, 80, [], 26)?.id, 'r100');
  assert.equal(findRewardReachedByPurchase(rewards, 80, [], 19), null);
  // Already reached by the balance or by the orders on the way: not this purchase.
  assert.equal(findRewardReachedByPurchase(rewards, 100, [], 26), null);
  assert.equal(findRewardReachedByPurchase(rewards, 80, pending, 26), null);
  assert.equal(findRewardReachedByPurchase(rewards, 80, pending, 45)?.id, 'r150');
  // Sold out, inactive and deleted rewards are never promised.
  assert.equal(findRewardReachedByPurchase(rewards.filter((reward) => reward.id !== 'r100' && reward.id !== 'r150'), 80, [], 40), null);
  // A negative balance must be covered first.
  assert.equal(findRewardReachedByPurchase(rewards, -50, pending, 100), null);
  assert.equal(findRewardReachedByPurchase(rewards, -50, pending, 120)?.id, 'r100');
  assert.equal(findRewardReachedByPurchase([], 0, pending, 500), null);
  assert.equal(findRewardReachedByPurchase(rewards, 50, pending, 0), null);
});

test('the pending order after which a reward is reachable', () => {
  const pending = [
    { code: 'GR-1', points: 10, pickup: false, stage: 'waiting' },
    { code: 'GR-2', points: 30, pickup: true, stage: 'waiting' },
  ];
  assert.equal(pendingOrderThatReaches(100, 90, pending)?.code, 'GR-1');
  assert.equal(pendingOrderThatReaches(100, 85, pending)?.code, 'GR-2');
  assert.equal(pendingOrderThatReaches(100, 80, pending)?.code, 'GR-2');
  assert.equal(pendingOrderThatReaches(100, 50, pending), null);
  assert.equal(pendingOrderThatReaches(100, 100, pending), null);
  assert.equal(pendingOrderThatReaches(0, 0, pending), null);
  assert.equal(describeRewardReachedByOrder(pending[0]), 'Lo podés canjear cuando salga tu pedido GR-1');
  assert.equal(describeRewardReachedByOrder(pending[1]), 'Lo podés canjear cuando retirés tu pedido GR-2');
  assert.equal(describeRewardReachedByOrder({ code: 'GR-3', stage: 'crediting' }), 'Lo podés canjear cuando se sumen los puntos de tu pedido GR-3');
  assert.equal(describeRewardReachedByOrder(null), '');
});

test('checkout and confirmation say when the points arrive', () => {
  assert.deepEqual(describeCheckoutPoints({ points: 26.8, pickup: false }), {
    headline: 'Unos 26 puntos con esta compra.',
    timing: 'Se suman cuando tu pedido salga a entrega y podés canjearlos desde tu próximo pedido.',
    reach: '',
  });
  assert.equal(describeCheckoutPoints({ points: 26, pickup: true }).timing,
    'Se suman cuando retirés tu pedido y podés canjearlos desde tu próximo pedido.');
  assert.equal(describeCheckoutPoints({ points: 26, reachedReward: { name: 'Premio 100' } }).reach,
    'Con esta compra llegarías a Premio 100.');
  assert.deepEqual(describeCheckoutPoints({ points: 0 }), { headline: '', timing: '', reach: '' });
  assert.equal(describeOrderPlacedPoints({ points: 26 }), 'Cuando tu pedido salga, sumás unos 26 puntos Miembro Gold.');
  assert.equal(describeOrderPlacedPoints({ points: 26, pickup: true }), 'Cuando retirés tu pedido, sumás unos 26 puntos Miembro Gold.');
  assert.equal(describeOrderPlacedPoints({ points: 0 }), '');
});
