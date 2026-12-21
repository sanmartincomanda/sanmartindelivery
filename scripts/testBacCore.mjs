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
import { bacStaffPaymentView, bacTotalBrakeMessage, formatBacMoney } from '../src/services/bacStaffPayment.js';
import {
  bacDisableConsequences,
  bacEnableConsequences,
  bacReviewRows,
  bacSettingsToForm,
  buildBacSettingsWrite,
  normalizeBacAdminSettings,
  parseCustomerSearch,
  validateBacForm,
} from '../src/apps/manager/bac/bacAdminModel.js';
import { bacHostedFrameForm } from '../src/services/bacHostedPage.js';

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

// Comanda: what staff see for a card payment and what they can do.
const AUTHORIZED_AT = Date.UTC(2026, 11, 21, 15, 0);
const NOW = AUTHORIZED_AT + 2 * 3_600_000;
const authorized = (extra = {}) => ({
  status: 'authorized', reservedAmount: 550, authorizedAt: AUTHORIZED_AT,
  captureDeadline: AUTHORIZED_AT + 96 * 3_600_000, ...extra,
});
const weighed = (extra = {}) => ({
  estado: 'Preparado', total: 512.4, totalAproximado: false,
  totalActualizadoAt: new Date(AUTHORIZED_AT + 3_600_000).toISOString(),
  sicarQuote: { status: 'synced' }, ...extra,
});
const ids = (view) => view.actions.map((action) => action.id);

check('Comanda: loading and missing payment', () => {
  assert.equal(bacStaffPaymentView(undefined, {}).title, 'Cargando el pago con tarjeta…');
  const missing = bacStaffPaymentView(null, {});
  assert.equal(missing.tone, 'warn');
  assert.equal(missing.auto, null);
  assert.deepEqual(missing.actions, []);
});

check('Comanda: reserved, waiting for the weighed total', () => {
  const view = bacStaffPaymentView(authorized(), { estado: 'Pendiente', total: 500, totalAproximado: true }, { now: NOW });
  assert.equal(view.tag, 'Reservado');
  assert.equal(view.title, 'Fondos reservados C$550.00');
  assert.match(view.detail, /preparado/);
  assert.deepEqual(ids(view), [], 'staff cannot release a reserve that is still in use');
  assert.equal(view.auto, null);
  assert.deepEqual(ids(bacStaffPaymentView(authorized(), { estado: 'Pendiente' }, { now: NOW, isAdmin: true })), ['void_force']);
  // Prepared but the total was not saved after the card was authorized.
  const stale = bacStaffPaymentView(authorized(), weighed({ totalActualizadoAt: new Date(AUTHORIZED_AT - 1).toISOString() }), { now: NOW });
  assert.equal(stale.readiness.reason, 'TOTAL_NOT_FINAL');
  assert.equal(stale.auto, null);
  const sicar = bacStaffPaymentView(authorized(), weighed({ sicarQuote: { status: 'pending' } }), { now: NOW });
  assert.equal(sicar.readiness.reason, 'SICAR_PENDING');
  assert.match(sicar.detail, /SICAR/);
});

check('Comanda: ready orders are charged on their own, once', () => {
  const view = bacStaffPaymentView(authorized(), weighed(), { now: NOW });
  assert.equal(view.auto, 'capture');
  assert.deepEqual(ids(view), ['capture']);
  assert.equal(view.actions[0].label, 'Cobrar C$512.40');
  assert.equal(bacStaffPaymentView(authorized({ captureAttempts: 1 }), weighed(), { now: NOW }).auto, null, 'a failed try waits for a person');
  assert.equal(bacStaffPaymentView(authorized({ attention: { code: 'VERIFY_CAPTURE' } }), weighed(), { now: NOW }).auto, null);
  assert.equal(
    bacStaffPaymentView(authorized({ attention: { code: 'VERIFY_CAPTURE' } }), weighed(), { now: NOW }).notice,
    'Powertranz no confirmó el cobro. Consultá el estado antes de cobrar de nuevo.'
  );
  const late = bacStaffPaymentView(authorized(), weighed(), { now: AUTHORIZED_AT + 97 * 3_600_000 });
  assert.equal(late.auto, null, 'never after the 96 hours');
  assert.equal(late.tone, 'danger');
});

check('Comanda: a total above the reserve is never charged', () => {
  const view = bacStaffPaymentView(authorized(), weighed({ total: 600 }), { now: NOW });
  assert.equal(view.readiness.reason, 'OVER_LIMIT');
  assert.equal(view.tone, 'danger');
  assert.equal(view.auto, null);
  assert.deepEqual(ids(view), []);
});

check('Comanda: cancelled orders release the reserve', () => {
  const view = bacStaffPaymentView(authorized(), weighed({ estado: 'Cancelado' }), { now: NOW });
  assert.equal(view.auto, 'void');
  assert.deepEqual(ids(view), ['void']);
  assert.deepEqual(ids(bacStaffPaymentView(authorized(), { estado: 'Anulado' }, { now: NOW, isAdmin: true })), ['void']);
});

check('Comanda: charged, and refunds for admins only', () => {
  const payment = { status: 'captured', reservedAmount: 550, capturedAmount: 512.4, releasedAmount: 37.6, cardBrand: 'Visa' };
  const staff = bacStaffPaymentView(payment, weighed({ estado: 'Entregado' }), { now: NOW });
  assert.equal(staff.tag, 'Cobrado');
  assert.equal(staff.detail, 'Liberado C$37.60 · Visa');
  assert.deepEqual(ids(staff), []);
  assert.equal(staff.auto, null);
  const admin = bacStaffPaymentView(payment, weighed(), { now: NOW, isAdmin: true });
  assert.deepEqual(ids(admin), ['refund']);
  assert.equal(admin.actions[0].maxAmount, 512.4);
  const partial = bacStaffPaymentView({ ...payment, refundedAmount: 100 }, weighed(), { now: NOW, isAdmin: true });
  assert.equal(partial.tag, 'Reembolso parcial');
  assert.equal(partial.actions[0].maxAmount, 412.4);
  assert.deepEqual(ids(bacStaffPaymentView({ ...payment, refundedAmount: 512.4 }, weighed(), { now: NOW, isAdmin: true })), []);
  // Cancelled after the charge: staff see that a refund is missing.
  const cancelledView = bacStaffPaymentView(payment, weighed({ estado: 'Cancelado' }), { now: NOW });
  assert.deepEqual([cancelledView.tone, cancelledView.tag], ['warn', 'Falta reembolso']);
  assert.match(cancelledView.detail, /^El pedido está anulado: un administrador tiene que reembolsar\./);
  assert.equal(cancelledView.auto, null, 'never refunded on its own');
  assert.equal(bacStaffPaymentView({ ...payment, refundedAmount: 512.4 }, weighed({ estado: 'Cancelado' }), { now: NOW }).tag, 'Reembolso parcial');
});

check('Comanda: stuck payments: anyone asks Powertranz, admins record the answer', () => {
  const capture = { status: 'verifying', pendingOperation: 'capture', reservedAmount: 550 };
  assert.deepEqual(ids(bacStaffPaymentView(capture, weighed(), { now: NOW })), ['verify']);
  const admin = bacStaffPaymentView(capture, weighed(), { now: NOW, isAdmin: true });
  assert.deepEqual(ids(admin), ['verify', 'resolve']);
  assert.deepEqual(admin.actions[1].choices.map(([status]) => status), ['captured', 'authorized']);
  const review = bacStaffPaymentView({ status: 'needs_review' }, {}, { now: NOW, isAdmin: true });
  assert.deepEqual(review.actions[1].choices.map(([status]) => status), ['authorized', 'declined']);
});

check('Comanda: the other statuses have no actions', () => {
  for (const status of ['starting', 'awaiting_card', 'completing', 'capturing', 'voiding', 'voided', 'refunding', 'refunded', 'declined', 'expired']) {
    const view = bacStaffPaymentView({ status, capturedAmount: 10, refundedAmount: 10 }, weighed(), { now: NOW, isAdmin: true });
    assert.deepEqual(ids(view), [], status);
    assert.equal(view.auto, null, status);
    assert.ok(view.tag && view.title, status);
  }
});

check('Comanda: the total brake', () => {
  assert.match(bacTotalBrakeMessage(undefined, 100), /Cargando/);
  assert.match(bacTotalBrakeMessage(null, 100), /No encontramos/);
  assert.equal(bacTotalBrakeMessage(authorized(), 550), '', 'exactly the reserve is fine');
  assert.equal(bacTotalBrakeMessage(authorized(), 549.999), '');
  assert.equal(
    bacTotalBrakeMessage(authorized(), 550.5),
    'El total pesado (C$550.50) pasa lo reservado en la tarjeta (C$550.00). Ajustá las cantidades: no se puede cobrar más de lo reservado.'
  );
  assert.equal(bacTotalBrakeMessage({ status: 'captured', reservedAmount: 550 }, 900), '', 'only a live reserve brakes');
  assert.equal(formatBacMoney(1234.5), 'C$1,234.50');
});

// Delivery Manager › Pagos con tarjeta.
check('settings: off, 10% and 3 days until an admin changes them', () => {
  const empty = normalizeBacAdminSettings(null);
  assert.deepEqual([empty.enabled, empty.marginPercent, empty.maxScheduleDays, empty.testers], [false, 10, 3, []]);
  assert.deepEqual(bacSettingsToForm(null), { marginPercent: '10', maxScheduleDays: '3' });
  const odd = normalizeBacAdminSettings({ enabled: 'yes', marginPercent: 80, maxScheduleDays: -1, testers: { a: true, b: false, c: 'x' } });
  assert.deepEqual([odd.enabled, odd.marginPercent, odd.maxScheduleDays, odd.testers], [false, 10, 3, ['a']]);
});

check('settings form: margin 0 to 30 with one decimal, days 0 to 3', () => {
  assert.deepEqual(validateBacForm({ marginPercent: '12,5', maxScheduleDays: '2' }).values, { marginPercent: 12.5, maxScheduleDays: 2 });
  assert.equal(validateBacForm({ marginPercent: '0', maxScheduleDays: '0' }).valid, true);
  for (const marginPercent of ['', '31', '-1', '10.25', 'diez']) {
    assert.ok(validateBacForm({ marginPercent, maxScheduleDays: '3' }).errors.marginPercent, marginPercent);
  }
  for (const maxScheduleDays of ['4', '1.5', '']) {
    assert.ok(validateBacForm({ marginPercent: '10', maxScheduleDays }).errors.maxScheduleDays, maxScheduleDays);
  }
});

check('settings write: the whole node, keeping what it does not change', () => {
  const raw = { enabled: false, marginPercent: 12, maxScheduleDays: 2, allowNon3ds: false, testers: { a: true } };
  const now = 1_700_000_000_000;
  assert.deepEqual(buildBacSettingsWrite(raw, { testers: { b: true } }, { uid: 'admin-1', now }), {
    enabled: false, marginPercent: 12, maxScheduleDays: 2, allowNon3ds: false, testers: { a: true, b: true }, updatedAt: now, updatedBy: 'admin-1',
  });
  assert.equal(buildBacSettingsWrite(raw, { testers: { a: false } }, { uid: 'admin-1', now }).testers, null);
  assert.equal(buildBacSettingsWrite(raw, { enabled: true }, { uid: 'admin-1', now }).testers.a, true);
  assert.equal(buildBacSettingsWrite(null, {}, { uid: 'admin-1', now }).enabled, false, 'never on by default');
  assert.equal(buildBacSettingsWrite({ ...raw, allowNon3ds: true }, {}, { uid: 'admin-1', now }).allowNon3ds, true, 'the screen does not touch 3DS');
});

check('switch sheet: what changes for the customers', () => {
  const settings = normalizeBacAdminSettings({ marginPercent: 10, maxScheduleDays: 1, testers: { a: true, b: true } });
  assert.match(bacEnableConsequences(settings).join(' '), /10% en los productos que se pesan/);
  assert.match(bacEnableConsequences(settings).join(' '), /de hoy a 1 día\./);
  assert.match(bacDisableConsequences(settings)[0], /las 2 cuentas de prueba/);
  assert.match(bacDisableConsequences(normalizeBacAdminSettings(null))[0], /Nadie/);
});

check('test accounts: search by email, phone or code', () => {
  assert.deepEqual(parseCustomerSearch(' Ana@Correo.com '), { field: 'email', value: 'ana@correo.com' });
  assert.deepEqual(parseCustomerSearch('8888-7777').variants, ['88887777', '50588887777', '+50588887777']);
  assert.equal(parseCustomerSearch('+505 8888 7777').field, 'telefono');
  assert.deepEqual(parseCustomerSearch('sm-104'), { field: 'codigo', value: 'SM-104' });
  assert.ok(parseCustomerSearch('  ').error);
});

check('payments to review: stuck or flagged, oldest first', () => {
  const rows = bacReviewRows([
    { a: { status: 'verifying', pendingOperation: 'capture', reservedAmount: 100, updatedAt: 30 } },
    { b: { status: 'needs_review', reservedAmount: 50, updatedAt: 10 } },
    {
      c: { status: 'authorized', reservedAmount: 70, attention: { code: 'CAPTURE_DUE_SOON', at: 20 }, captureDeadline: 5 },
      d: { status: 'authorized', reservedAmount: 70 },
    },
  ], 100);
  assert.deepEqual(rows.map((row) => row.key), ['b', 'c', 'a']);
  assert.equal(rows[1].overdue, true);
  assert.match(rows[1].problem, /vence pronto/);
  assert.equal(rows[2].amount, 'C$100.00');
  assert.deepEqual(bacReviewRows([null, undefined, {}]), []);
});

// The bank's answer (RedirectData) goes, untouched, with its ticket, into the
// card frame, to bac-hosted-frame (which checks the ticket and isolates it).
const FRAME_URL = 'https://tienda.sanmartinsr.com/.netlify/functions/bac-hosted-frame';
const TICKET = `${Date.now() + 600_000}.${'a'.repeat(43)}`;
const answer = { orderKey: '2026-12-21-GR-003', frameTicket: TICKET, redirectData: '<html><body><form id="f"></form><script>document.forms[0].submit()</script></body></html>' };

check('the bank page: Powertranz\'s answer goes as is, with its ticket, to our bridge page', () => {
  assert.deepEqual(bacHostedFrameForm(answer, FRAME_URL), {
    action: FRAME_URL,
    method: 'post',
    fields: [['orderKey', answer.orderKey], ['ticket', TICKET], ['redirectData', answer.redirectData]],
  });
  // Scripts, handlers and all: the store does not touch it.
  const raw = `<body onload="go()">${'x'.repeat(1000)}<script>window.a = 1</script></body>`;
  assert.equal(bacHostedFrameForm({ ...answer, redirectData: raw }, FRAME_URL).fields[2][1], raw);
  // Local tests: the functions on 127.0.0.1.
  assert.equal(bacHostedFrameForm(answer, 'http://127.0.0.1:8888/.netlify/functions/bac-hosted-frame').action, 'http://127.0.0.1:8888/.netlify/functions/bac-hosted-frame');
});

check('the bank page: nothing opens without an answer, a ticket and our page', () => {
  assert.equal(bacHostedFrameForm({ ...answer, redirectData: '' }, FRAME_URL), null, 'no answer');
  assert.equal(bacHostedFrameForm({ ...answer, redirectData: '   ' }, FRAME_URL), null, 'blank answer');
  assert.equal(bacHostedFrameForm({ ...answer, redirectData: { html: 'x' } }, FRAME_URL), null, 'not text');
  assert.equal(bacHostedFrameForm({ ...answer, redirectData: 'x'.repeat(400_001) }, FRAME_URL), null, 'too long');
  assert.equal(bacHostedFrameForm({ ...answer, frameTicket: '' }, FRAME_URL), null, 'no ticket');
  assert.equal(bacHostedFrameForm({ ...answer, frameTicket: 'abc.def' }, FRAME_URL), null, 'bad ticket');
  assert.equal(bacHostedFrameForm({ ...answer, orderKey: '../x' }, FRAME_URL), null, 'bad order');
  assert.equal(bacHostedFrameForm(answer, ''), null, 'no page');
  assert.equal(bacHostedFrameForm(answer, 'http://evil.example/frame'), null, 'plain http elsewhere');
  assert.equal(bacHostedFrameForm(answer, 'javascript:alert(1)'), null, 'javascript:');
  assert.equal(bacHostedFrameForm(answer, '/.netlify/functions/bac-hosted-frame'), null, 'relative');
  assert.equal(bacHostedFrameForm(undefined, FRAME_URL), null);
});

console.log(`BAC core: ${checks} checks passed.`);
