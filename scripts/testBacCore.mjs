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
import { readBacHostedForm, withoutEventHandlers } from '../src/services/bacHostedPage.js';
import { JSDOM } from 'jsdom';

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

// The bank's answer (RedirectData) is only read, never run: jsdom's DOMParser,
// like the browser's, runs no scripts.
const { DOMParser: JsdomParser } = new JSDOM('').window;
const parseHtml = (html) => new JsdomParser().parseFromString(html, 'text/html');
const PTZ = 'https://staging.ptranz.com';
const readForm = (html, origins = [PTZ]) => readBacHostedForm(html, origins, parseHtml);

check('the bank page: the form in Powertranz\'s answer, whatever submits it', () => {
  const withScript = `<html><body><form id="f" method="POST" action="${PTZ}/api/spi/hpp?x=1">
    <input type="hidden" name="SpiToken" value="tok-1"><input type="hidden" name="Empty">
    <input type="submit" name="go" value="Ir"><input type="checkbox" name="off" value="1"><input type="checkbox" name="on" value="1" checked>
    <textarea name="note">hola</textarea><select name="lang"><option value="es">es</option><option value="en" selected>en</option></select>
    <input type="hidden" name="gone" value="x" disabled>
  </form><script>document.getElementById('f').submit();</script></body></html>`;
  assert.deepEqual(readForm(withScript), {
    action: `${PTZ}/api/spi/hpp?x=1`,
    method: 'post',
    enctype: '',
    fields: [['SpiToken', 'tok-1'], ['Empty', ''], ['on', '1'], ['note', 'hola'], ['lang', 'en']],
  });
  const withOnload = `<body onload="document.forms[0].submit()"><form action="${PTZ}/hpp" enctype="multipart/form-data"><input name="a" value="b"></form></body>`;
  assert.deepEqual(readForm(withOnload), { action: `${PTZ}/hpp`, method: 'get', enctype: 'multipart/form-data', fields: [['a', 'b']] });
  // The first form that goes to Powertranz wins; others are ignored.
  const two = `<form action="https://evil.example/x"><input name="a" value="1"></form><form method="post" action="${PTZ}/ok"><input name="b" value="2"></form>`;
  assert.deepEqual(readForm(two).fields, [['b', '2']]);
});

check('the bank page: event handlers are dropped before reading, values are kept', () => {
  assert.equal(
    withoutEventHandlers(`<body onload="document.forms[0].submit()" class=a><form ONSUBMIT='x()' action="${PTZ}/h?a=1&b=2"><input name="t" value="a onload=b > c" onfocus=z()></form><p>texto onload="no"</p></body>`),
    `<body class=a><form action="${PTZ}/h?a=1&b=2"><input name="t" value="a onload=b > c"></form><p>texto onload="no"</p></body>`,
  );
  const read = readForm(`<body onload="go()"><form method="post" action="${PTZ}/h"><input name="t" value="x onclick=y" onfocus="z()"></form></body>`);
  assert.deepEqual(read.fields, [['t', 'x onclick=y']]);
  // What the browser's parser gets has no handlers left (Chromium would report them).
  const given = [];
  readBacHostedForm(`<body onload="go()"><form onsubmit="x()" action="${PTZ}/h"><img src=x onerror=y()></form></body>`, [PTZ], (html) => {
    given.push(html);
    return parseHtml(html);
  });
  assert.equal(given.length, 1);
  assert.doesNotMatch(given[0], /\son[a-z]+\s*=/i, 'the parser got event handlers');
});

check('the bank page: nothing opens unless the form goes to Powertranz', () => {
  const form = (action) => `<form method="post" action="${action}"><input type="hidden" name="SpiToken" value="t"></form><script>document.forms[0].submit()</script>`;
  assert.equal(readForm(form('https://evil.example/hpp')), null, 'another site');
  assert.equal(readForm(form('https://staging.ptranz.com.evil.example/hpp')), null, 'a look-alike');
  assert.equal(readForm(form('http://staging.ptranz.com/hpp')), null, 'plain http');
  assert.equal(readForm(form("javascript:parent.document.body.innerHTML='x'")), null, 'javascript:');
  assert.equal(readForm(form('/hpp/relative')), null, 'a relative address would point at the store');
  assert.equal(readForm(form('data:text/html,<script>alert(1)</script>')), null, 'data:');
  assert.equal(readForm('<p>Hola</p><script>location = "https://evil.example"</script>'), null, 'no form');
  assert.equal(readForm(''), null);
  assert.equal(readForm(form(`${PTZ}/hpp`), []), null, 'the server named no origin');
  assert.equal(readForm(form(`${PTZ}/hpp`), ['javascript:x', '*', 'https://*.ptranz.com']), null, 'bad origins are ignored');
  assert.equal(readForm(form(`${PTZ}/hpp`) + 'x'.repeat(200_001)), null, 'too long');
  const many = `<form action="${PTZ}/hpp">${'<input name="a" value="1">'.repeat(61)}</form>`;
  assert.equal(readForm(many), null, 'too many fields');
  // Local tests: the simulated Powertranz on 127.0.0.1.
  assert.equal(readForm(form('http://127.0.0.1:4555/hpp/t'), ['http://127.0.0.1:4555']).action, 'http://127.0.0.1:4555/hpp/t');
  // Parsing never runs the answer's scripts.
  const { window } = new JSDOM('');
  window.ran = false;
  readBacHostedForm(`${form(`${PTZ}/hpp`)}<script>window.ran = true</script><img src=x onerror="window.ran = true">`, [PTZ], (html) => new window.DOMParser().parseFromString(html, 'text/html'));
  assert.equal(window.ran, false);
});

console.log(`BAC core: ${checks} checks passed.`);
