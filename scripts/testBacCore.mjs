// The BAC rules the store and the server share (src/services/bacPaymentCore.js).
import assert from 'node:assert/strict';
import {
  BAC_ONLINE_PAYMENT,
  bacManaguaDate,
  bacOrderDeadline,
  bacScheduleAllowed,
  computeBacReserve,
  isBacOnlinePayment,
  isBacPaymentHeld,
  isBacPaymentWaiting,
  isBacWeighedItem,
} from '../src/services/bacPaymentCore.js';

let checks = 0;
const check = (label, run) => {
  try {
    run();
    checks += 1;
  } catch (error) {
    throw new Error(`${label}: ${error.message}`);
  }
};

check('the BAC label, any case or accents', () => {
  assert.equal(isBacOnlinePayment('TARJETA EN LINEA BAC'), true);
  assert.equal(isBacOnlinePayment('tarjeta en línea bac'), true);
  assert.equal(isBacOnlinePayment('TARJETA'), false, 'the POS is not BAC');
  assert.equal(isBacOnlinePayment(''), false);
  assert.equal(BAC_ONLINE_PAYMENT, 'TARJETA EN LINEA BAC');
});

check('weighed products carry the margin; units, boxes, delivery and gifts do not', () => {
  assert.equal(isBacWeighedItem({ unidad: 'lb' }), true);
  assert.equal(isBacWeighedItem({ unit: 'Kg' }), true);
  assert.equal(isBacWeighedItem({ unidad: 'unidad' }), false);
  assert.equal(isBacWeighedItem({ unidad: 'lb', boxSale: { poundsPerBox: 10 } }), false);
  assert.equal(isBacWeighedItem({ unidad: 'lb', ventaPorCaja: { boxes: 1 } }), false);
  assert.equal(isBacWeighedItem({ unidad: 'lb', codigo: '00171' }), false);
  assert.equal(isBacWeighedItem({ unidad: 'lb', sourceType: 'reward' }), false);
});

check('reserve = estimated total + margin of the weighed products', () => {
  const reserve = computeBacReserve({
    total: 760,
    items: [
      { unidad: 'lb', cantidad: 2, precioUnitario: 300, subtotal: 600 },
      { unidad: 'unidad', cantidad: 1, precioUnitario: 80, subtotal: 80 },
      { unidad: 'lb', codigo: '00247', subtotal: 80 },
    ],
  }, 10);
  assert.deepEqual(reserve, { estimatedTotal: 760, weighedSubtotal: 600, marginPercent: 10, marginAmount: 60, reservedAmount: 820 });
  assert.equal(computeBacReserve({ total: 80, items: { a: { unidad: 'unidad', subtotal: 80 } } }, 10).reservedAmount, 80, 'nothing weighed, no margin');
  assert.equal(computeBacReserve({ total: 100.1, items: [{ unidad: 'lb', subtotal: 33.33 }] }, 10).reservedAmount, 103.43, 'rounded to cents');
});

check('the 30 minutes count from the server hold time first', () => {
  assert.equal(bacOrderDeadline({ paymentHoldSince: 1_000_000, timestampIngresoMs: 5_000_000 }), 1_000_000 + 30 * 60_000);
  assert.equal(bacOrderDeadline({ timestampIngresoMs: 2_000_000 }), 2_000_000 + 30 * 60_000);
  assert.equal(bacOrderDeadline({}), 0);
});

check('waiting and held', () => {
  assert.equal(isBacPaymentWaiting({ paymentHold: 'bac' }), true);
  assert.equal(isBacPaymentWaiting({ paymentHold: 'bac_closed' }), false);
  assert.equal(isBacPaymentHeld({ paymentHold: 'bac' }), true);
  assert.equal(isBacPaymentHeld({ paymentHold: 'bac_closed' }), true);
  assert.equal(isBacPaymentHeld({ paymentHold: null }), false);
  assert.equal(isBacPaymentHeld({}), false);
});

check('scheduled orders: today up to 3 days', () => {
  assert.equal(bacScheduleAllowed('', '2026-12-20', 3), true, 'not scheduled');
  assert.equal(bacScheduleAllowed('2026-12-23', '2026-12-20', 3), true);
  assert.equal(bacScheduleAllowed('2026-12-24', '2026-12-20', 3), false);
  assert.equal(bacScheduleAllowed('2027-01-01', '2026-12-30', 3), true, 'across the year');
  assert.equal(bacScheduleAllowed('2026-12-21', '2026-12-20', 0), false, 'same day only');
});

check('today in Managua, not in UTC', () => {
  // 2026-12-21 03:00 UTC is still 2026-12-20 in Managua (UTC-6).
  assert.equal(bacManaguaDate(Date.UTC(2026, 11, 21, 3, 0)), '2026-12-20');
  assert.equal(bacManaguaDate(Date.UTC(2026, 11, 21, 7, 0)), '2026-12-21');
});

console.log(`BAC core: ${checks} checks passed.`);
