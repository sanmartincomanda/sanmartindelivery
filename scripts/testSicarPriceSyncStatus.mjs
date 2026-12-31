// What AdminTV says about the automatic SICAR prices (src/services/sicarPriceSyncStatus.js).
//   npm run test:sicar-price-status
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeSicarPriceSync, formatSyncMoment } from '../src/services/sicarPriceSyncStatus.js';

// 31 Dec 2026, 10:40 in Managua (UTC-6).
const NOW = Date.UTC(2026, 11, 31, 16, 40);
const MIN = 60 * 1000;

test('times are in Managua: today, yesterday or the date', () => {
  assert.match(formatSyncMoment(NOW - 10 * MIN, NOW), /^hoy 10:30/);
  assert.match(formatSyncMoment(NOW - 24 * 60 * MIN, NOW), /^ayer 10:40/);
  assert.match(formatSyncMoment(NOW - 3 * 24 * 60 * MIN, NOW), /^28\/12 10:40/);
  assert.equal(formatSyncMoment(0, NOW), '');
});

test('before the first run it says when it starts', () => {
  const view = describeSicarPriceSync(null, NOW);
  assert.equal(view.tone, 'idle');
  assert.match(view.lines[0], /Todavía no hay revisiones/);
});

test('a recent run with changes, manual prices and one for review', () => {
  const view = describeSicarPriceSync({
    ok: true, checkedAt: NOW - 10 * MIN, changed: 3, changedAt: NOW - 10 * MIN, manual: 2, review: ['00050'], reviewCount: 1,
  }, NOW);
  assert.equal(view.tone, 'warning');
  assert.match(view.lines[0], /^Revisa SICAR cada 30 minutos\. Última revisión: hoy 10:30.*, 3 precios actualizados\.$/);
  assert.match(view.lines[1], /^Último cambio de precios: hoy 10:30/);
  assert.equal(view.lines[2], '2 productos con precio manual no se tocan.');
  assert.match(view.lines[3], /^Para revisar: 00050\. .*"Actualizar precios SICAR"\.$/);
});

test('a quiet run is fine; one manual product reads in singular', () => {
  const view = describeSicarPriceSync({ ok: true, checkedAt: NOW - 5 * MIN, changed: 0, changedAt: NOW - 3 * 24 * 60 * MIN, manual: 1 }, NOW);
  assert.equal(view.tone, 'ok');
  assert.match(view.lines[0], /sin cambios\.$/);
  assert.match(view.lines[1], /28\/12/);
  assert.equal(view.lines[2], '1 producto con precio manual no se toca.');
});

test('a failed run says where, never the error text', () => {
  const sicar = describeSicarPriceSync({ ok: false, failedAt: 'sicar', checkedAt: NOW - 5 * MIN }, NOW);
  assert.equal(sicar.tone, 'error');
  assert.match(sicar.lines[0], /no pudo leer los precios de SICAR\. Se reintenta cada 30 minutos\./);
  assert.match(describeSicarPriceSync({ ok: false, failedAt: 'firebase', checkedAt: NOW }, NOW).lines[0], /no pudo guardar en la tienda/);
});

test('no run for more than 75 minutes: the integrator is probably off', () => {
  const view = describeSicarPriceSync({ ok: true, checkedAt: NOW - 80 * MIN, changed: 0 }, NOW);
  assert.equal(view.tone, 'error');
  assert.match(view.lines[0], /^No hay revisiones desde hoy 9:20\s?a\.\s?m\. Revisá que la computadora de SICAR y el integrador estén encendidos\.$/);
  assert.equal(view.lines.length, 1, 'the time is said once');
  const failedToo = describeSicarPriceSync({ ok: false, failedAt: 'sicar', checkedAt: NOW - 80 * MIN }, NOW);
  assert.equal(failedToo.lines[1], 'Esa última revisión no pudo leer los precios de SICAR.');
  assert.equal(describeSicarPriceSync({ ok: true, checkedAt: NOW - 70 * MIN, changed: 0 }, NOW).tone, 'ok');
});

test('no double period after a time', () => {
  const view = describeSicarPriceSync({ ok: true, checkedAt: NOW - 80 * MIN, changedAt: NOW - 24 * 60 * MIN }, NOW);
  for (const line of view.lines) assert.ok(!/\.\.$/.test(line), line);
});

test('a long review list says how many more', () => {
  const view = describeSicarPriceSync({ ok: true, checkedAt: NOW, review: ['A', 'B'], reviewCount: 25 }, NOW);
  assert.match(view.lines.at(-1), /^Para revisar: A, B y 23 más\./);
});
