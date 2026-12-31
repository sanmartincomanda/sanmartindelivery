// The preview of the automatic SICAR prices (scripts/sicarPricePreview.mjs),
// with a stand-in integrator and catalog: it reports and writes nothing.
//   npm run test:sicar-price-preview
import assert from 'node:assert/strict';
import test from 'node:test';
import { runPricePreview } from './sicarPricePreview.mjs';

const linked = (price, extra = {}) => ({ source: 'sicar', sicarPrice: price, overrides: { price: false }, ...extra });
const CATALOG = {
  '00010': { code: '00010', name: 'Lomo', price: 100, active: true, sync: linked(100) },
  '00030': { code: '00030', name: 'Costilla', price: 80, active: true, sync: linked(75, { overrides: { price: true } }) },
  '00050': { code: '00050', name: 'Pollo', price: 100, active: true, sync: linked(100) },
  '00060': { code: '00060', name: 'Res', price: 200, active: true, sync: linked(200), branchSettings: { granada: { price: 200, updatedBy: 'sicar:ana' } } },
  '00040': { code: '00040', name: 'Sin SICAR', price: 70, active: true },
  BOX_X: { code: 'BOX_X', name: 'Caja', price: 900, active: true, boxSale: { poundsPerBox: 5 }, sync: linked(900) },
};
const SICAR = { '00010': 120, '00030': 90, '00050': 300, '00060': 210, '00040': 75, BOX_X: 1 };

const fakeFetch = ({ branchId = 'granada' } = {}) => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    const reply = (payload) => ({ ok: true, status: 200, json: async () => payload });
    if (url.endsWith('/api/sicar/health')) return reply({ ok: true, branchId });
    if (url.includes('/storeCatalog.json')) return reply(CATALOG);
    if (url.endsWith('/api/sicar/prices')) {
      const { codes } = JSON.parse(options.body);
      return reply({ ok: true, products: codes.filter((code) => SICAR[code]).map((code) => ({ code, price: SICAR[code] })) });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchImpl, calls };
};

test('reports what would change, for review and manual, and writes nothing', async () => {
  const { fetchImpl, calls } = fakeFetch();
  const { lines, plan } = await runPricePreview({ bridgeUrl: 'http://127.0.0.1:3077', databaseUrl: 'https://db.example', fetchImpl });
  const text = lines.join('\n');
  assert.match(text, /No se escribio nada\./);
  assert.match(text, /Cambiarian solos: 3/);
  assert.match(text, /00010 {2}Lomo {2}C\$100\.00 -> C\$120\.00/);
  assert.match(text, /00060 {2}Res {2}C\$200\.00 -> C\$210\.00 {2}\(precio propio de Granada\)/);
  assert.match(text, /Para revisar .*: 1\n {2}00050 {2}Pollo {2}C\$100\.00 -> C\$300\.00/);
  assert.match(text, /Con precio manual \(no se tocan\): 1 {2}00030/);
  assert.equal(plan.unlinked.length, 0, 'products not linked to SICAR are not even asked about');
  assert.deepEqual(calls.find((call) => call.url.endsWith('/api/sicar/prices')).body.codes.sort(), ['00010', '00030', '00050', '00060']);
  assert.ok(calls.every((call) => call.method === 'GET' || call.url.endsWith('/api/sicar/prices')), 'only reads, and the local price question');
  assert.match(calls.find((call) => call.url.includes('storeCatalog')).url, /orderBy=%22active%22&equalTo=true$/, 'the public catalog query every visitor uses');
});

test('refuses to run on another branch\'s integrator', async () => {
  const { fetchImpl } = fakeFetch({ branchId: 'masaya' });
  await assert.rejects(runPricePreview({ bridgeUrl: 'http://127.0.0.1:3077', databaseUrl: 'https://db.example', fetchImpl }), /solo en Granada/);
});
