// Preview of the automatic SICAR prices (scripts/sicarPriceSync.mjs): what
// would change in the store with today's SICAR prices. Writes nothing.
//
// Run it on Granada's SICAR computer, in the integrator's folder, while the
// integrator is running (it already answers /api/sicar/prices locally):
//
//   node scripts/sicarPricePreview.mjs
//
// It reads the store's public catalog (the same list every visitor gets: active
// products only) and asks the local integrator for SICAR's prices. Nothing is
// written to Firebase, SICAR or any file.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planSicarPriceUpdates, SICAR_PRICE_SYNC_BRANCH_ID } from './sicarPriceSync.mjs';

const PUBLIC_DATABASE_URL = 'https://comanda-digital-ac1ec-default-rtdb.firebaseio.com';
const isLinked = (product) => String(product?.sync?.source || '').trim().toLowerCase() === 'sicar';
const money = (value) => `C$${Number(value || 0).toFixed(2)}`;

export const readBridgeUrl = (root) => {
  const file = [resolve(root, 'sicar.local.json'), resolve(process.cwd(), 'sicar.local.json')].find((path) => existsSync(path));
  const config = file ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const port = Number(process.env.SICAR_BRIDGE_PORT || config.bridgePort || 3077);
  return `http://127.0.0.1:${port}`;
};

const readJson = async (fetchImpl, url, options) => {
  const response = await fetchImpl(url, options);
  if (!response.ok) throw new Error(`${url.split('?')[0]} respondio ${response.status}`);
  return response.json();
};

// → { lines, plan } — lines is the report, in Spanish.
export const runPricePreview = async ({
  bridgeUrl,
  databaseUrl = PUBLIC_DATABASE_URL,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
} = {}) => {
  const health = await readJson(fetchImpl, `${bridgeUrl}/api/sicar/health`);
  const branchId = String(health?.branchId || '').trim().toLowerCase();
  if (branchId !== SICAR_PRICE_SYNC_BRANCH_ID) {
    throw new Error(`Este integrador es de ${branchId || 'otra sucursal'}. Los precios automaticos corren solo en Granada.`);
  }
  const catalog = (await readJson(fetchImpl, `${databaseUrl}/storeCatalog.json?orderBy=%22active%22&equalTo=true`)) || {};
  const codes = Array.from(new Set(Object.values(catalog)
    .filter((product) => product?.code && !product.boxSale && isLinked(product))
    .map((product) => String(product.code).trim())));
  const answer = await readJson(fetchImpl, `${bridgeUrl}/api/sicar/prices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ codes }),
  });
  const rows = Array.isArray(answer?.products) ? answer.products : [];
  const plan = planSicarPriceUpdates({ catalog, sicarRows: rows, now });
  const nameOf = (code) => Object.values(catalog).find((product) => String(product?.code || '').trim() === code)?.name || '';
  const found = new Set(rows.map((row) => String(row?.code || '').trim()));

  const lines = [
    'Vista previa de precios automaticos desde SICAR (Granada). No se escribio nada.',
    `Productos activos vinculados a SICAR: ${codes.length}. SICAR respondio ${rows.length}.`,
    '',
    `Cambiarian solos: ${plan.changed.length}`,
    ...plan.changed.map((entry) => `  ${entry.code}  ${nameOf(entry.code)}  ${money(entry.from)} -> ${money(entry.to)}${entry.field === 'price' ? '' : '  (precio propio de Granada)'}`),
    '',
    `Para revisar (menos de la mitad o mas del doble, no se aplican solos): ${plan.review.length}`,
    ...plan.review.map((entry) => `  ${entry.code}  ${nameOf(entry.code)}  ${money(entry.from)} -> ${money(entry.to)}`),
    '',
    `Con precio manual (no se tocan): ${plan.manual.length}${plan.manual.length ? `  ${plan.manual.join(', ')}` : ''}`,
    `No encontrados en SICAR: ${codes.filter((code) => !found.has(code)).length}`,
    '',
    'Los productos inactivos no aparecen aqui; el integrador tambien los revisa.',
  ];
  return { lines, plan };
};

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  runPricePreview({ bridgeUrl: readBridgeUrl(root) })
    .then(({ lines }) => console.log(lines.join('\n')))
    .catch((error) => {
      console.error(`No se pudo hacer la vista previa: ${error?.message || error}`);
      if (/fetch failed|ECONNREFUSED/i.test(String(error?.message || error?.cause || ''))) {
        console.error('El integrador no responde en esta PC. Revisa que la tarea "SanMartin SICAR Integrator" este corriendo.');
      }
      process.exitCode = 1;
    });
}
