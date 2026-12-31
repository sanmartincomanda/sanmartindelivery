// Store prices from SICAR, on their own (Granada's integrator only).
//
// Every 30 minutes it reads SICAR's prices for the products of the store's
// catalog and writes only the ones that changed. It does what the "Actualizar
// precios SICAR" buttons do, with three differences:
// - a price set by hand is left alone: the master price marked "Precio manual"
//   (sync.overrides.price) and a Granada branch price that someone typed;
// - products that are not linked to SICAR (no sync.source 'sicar') are left
//   alone: their price was typed when they were created;
// - a price that would drop below half or more than double is not applied on
//   its own: it is listed for review (the buttons still apply it).
// Nindirí uses Granada's prices, so it follows. The buttons stay as they are.
//
// storeCatalogMeta/updatedAt tells every store to download the catalog again,
// so it is touched only when a price changed. The run's result goes to
// storeCatalogMeta/sicarPriceSync (timestamps and counts only: it is public).
import { get, onValue, ref, update } from 'firebase/database';

export const SICAR_PRICE_SYNC_INTERVAL_MS = 30 * 60 * 1000;
export const SICAR_PRICE_SYNC_FIRST_RUN_MS = 60 * 1000;
export const SICAR_PRICE_SYNC_BRANCH_ID = 'granada';
export const SICAR_PRICE_SYNC_UPDATED_BY = 'sicar:auto';
// A new price must stay between half and double the current one.
export const SICAR_PRICE_SYNC_MIN_RATIO = 0.5;
export const SICAR_PRICE_SYNC_MAX_RATIO = 2;
const STORE_CATALOG_PATH = 'storeCatalog';
const STORE_CATALOG_META_PATH = 'storeCatalogMeta';
const STATUS_KEY = 'sicarPriceSync';
const WRITE_BATCH_SIZE = 100;
const MAX_LISTED_CODES = 20;

const roundPrice = (value) => Number(Number(value || 0).toFixed(2));
const cleanCode = (value) => String(value || '').trim();
export const catalogProductKey = (code) => cleanCode(code).replace(/[.#$/[\]]/g, '_');
const isLinkedToSicar = (product) => String(product?.sync?.source || '').trim().toLowerCase() === 'sicar';
const withinLimits = (next, current) => {
  if (!(current > 0)) return true;
  const ratio = next / current;
  return ratio >= SICAR_PRICE_SYNC_MIN_RATIO && ratio <= SICAR_PRICE_SYNC_MAX_RATIO;
};

// A Granada price follows SICAR when SICAR wrote it, or when it still equals
// the last SICAR price we know. Anything else was typed for Granada.
const branchPriceFollowsSicar = (settings = {}, product = {}) =>
  /^sicar/i.test(String(settings.updatedBy || '').trim())
  || roundPrice(settings.price) === roundPrice(product?.sync?.sicarPrice);

// What to write for SICAR's prices, and what was left alone. Pure: no I/O.
export const planSicarPriceUpdates = ({ catalog = {}, sicarRows = [], branchId = SICAR_PRICE_SYNC_BRANCH_ID, now = Date.now() } = {}) => {
  const updates = {};
  const changed = [];
  const review = [];
  const manual = new Set();
  const unlinked = new Set();
  const syncedAt = new Date(now).toISOString();
  const byCode = new Map();
  for (const row of Array.isArray(sicarRows) ? sicarRows : []) {
    const code = cleanCode(row?.code);
    const price = roundPrice(row?.price);
    if (code && price > 0) byCode.set(code, price);
  }

  for (const [key, product] of Object.entries(catalog || {})) {
    const code = cleanCode(product?.code);
    if (!code || product?.boxSale || key !== catalogProductKey(code)) continue;
    const sicarPrice = byCode.get(code);
    if (!sicarPrice) continue;
    if (!isLinkedToSicar(product)) {
      unlinked.add(code);
      continue;
    }

    // Master price: what the store shows when the branch has no price of its own.
    const masterPrice = roundPrice(product.price);
    if (product.sync?.overrides?.price === true) {
      manual.add(code);
    } else if (masterPrice !== sicarPrice) {
      if (withinLimits(sicarPrice, masterPrice)) {
        updates[`${key}/price`] = sicarPrice;
        updates[`${key}/sync/sicarPrice`] = sicarPrice;
        updates[`${key}/sync/syncedAt`] = syncedAt;
        changed.push({ code, field: 'price', from: masterPrice, to: sicarPrice });
      } else {
        review.push({ code, from: masterPrice, to: sicarPrice });
      }
    }

    // Granada's own price, when it has one: it wins over the master price.
    const settings = product.branchSettings?.[branchId];
    const branchPrice = roundPrice(settings?.price);
    if (branchPrice > 0 && branchPrice !== sicarPrice) {
      if (!branchPriceFollowsSicar(settings, product)) {
        manual.add(code);
      } else if (withinLimits(sicarPrice, branchPrice)) {
        updates[`${key}/branchSettings/${branchId}/price`] = sicarPrice;
        updates[`${key}/branchSettings/${branchId}/updatedAt`] = now;
        updates[`${key}/branchSettings/${branchId}/updatedBy`] = SICAR_PRICE_SYNC_UPDATED_BY;
        changed.push({ code, field: `branchSettings/${branchId}/price`, from: branchPrice, to: sicarPrice });
      } else if (!review.some((entry) => entry.code === code)) {
        review.push({ code, from: branchPrice, to: sicarPrice });
      }
    }
  }

  return { updates, changed, review, manual: [...manual], unlinked: [...unlinked] };
};

const linkedCodesOf = (catalog = {}) => Array.from(new Set(
  Object.values(catalog || {})
    .filter((product) => product?.code && !product.boxSale && isLinkedToSicar(product))
    .map((product) => cleanCode(product.code))
    .filter(Boolean),
));

// fetchSicarPrices(codes) → [{ code, price }] from SICAR (the bridge's
// getSicarPriceRowsByCodes). database: an authenticated admin session.
export const createSicarPriceSyncManager = ({
  getDatabase,
  ensureSession = async () => {},
  fetchSicarPrices,
  branchId = SICAR_PRICE_SYNC_BRANCH_ID,
  intervalMs = SICAR_PRICE_SYNC_INTERVAL_MS,
  firstRunMs = SICAR_PRICE_SYNC_FIRST_RUN_MS,
  now = () => Date.now(),
  log = console,
} = {}) => {
  let catalog = null;
  let unsubscribe = null;
  let timer = null;
  let firstTimer = null;
  let running = null;
  let lastResult = null;
  // Prices written but the stores not told yet (the meta write failed).
  let storesNotTold = false;

  const database = () => getDatabase();

  // One download of the catalog, then only its changes.
  const watchCatalog = () => new Promise((resolve, reject) => {
    let settled = false;
    unsubscribe = onValue(ref(database(), STORE_CATALOG_PATH), (snapshot) => {
      catalog = snapshot.val() || {};
      if (!settled) {
        settled = true;
        resolve();
      }
    }, (error) => {
      log.error?.(`Precios SICAR: no se pudo leer el catalogo: ${error?.message || error}`);
      catalog = null;
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });

  const writeStatus = (status) => update(ref(database(), `${STORE_CATALOG_META_PATH}/${STATUS_KEY}`), status);

  const runOnce = async () => {
    if (running) return running;
    running = (async () => {
      const startedAt = now();
      let base = { branchId, checkedAt: startedAt, checkedAtIso: new Date(startedAt).toISOString() };
      let stage = 'firebase';
      try {
        await ensureSession();
        // The status is replaced on each run: keep when prices last changed.
        const previous = (await get(ref(database(), `${STORE_CATALOG_META_PATH}/${STATUS_KEY}`))).val() || {};
        if (Number(previous.changedAt) > 0) {
          base = { ...base, changedAt: Number(previous.changedAt), changedAtIso: String(previous.changedAtIso || '') };
        }
        const current = catalog || (await get(ref(database(), STORE_CATALOG_PATH))).val() || {};
        const codes = linkedCodesOf(current);
        if (codes.length === 0) {
          lastResult = { ...base, ok: true, changed: 0, manual: 0, unlinked: 0, missing: 0, review: [], reviewCount: 0 };
          const meta = storesNotTold ? { updatedAt: startedAt, updatedAtIso: base.checkedAtIso } : {};
          await update(ref(database(), STORE_CATALOG_META_PATH), { ...meta, [STATUS_KEY]: lastResult });
          storesNotTold = false;
          return lastResult;
        }
        stage = 'sicar';
        const rows = await fetchSicarPrices(codes);
        if (!Array.isArray(rows) || rows.length === 0) throw Object.assign(new Error('SICAR no devolvio precios.'), { stage: 'sicar' });
        stage = 'firebase';
        const plan = planSicarPriceUpdates({ catalog: current, sicarRows: rows, branchId, now: startedAt });
        const entries = Object.entries(plan.updates);
        for (let index = 0; index < entries.length; index += WRITE_BATCH_SIZE) {
          await update(ref(database(), STORE_CATALOG_PATH), Object.fromEntries(entries.slice(index, index + WRITE_BATCH_SIZE)));
        }
        const found = new Set(rows.map((row) => cleanCode(row?.code)));
        lastResult = {
          ...base,
          ok: true,
          changed: plan.changed.length,
          manual: plan.manual.length,
          unlinked: plan.unlinked.length,
          missing: codes.filter((code) => !found.has(code)).length,
          review: plan.review.slice(0, MAX_LISTED_CODES).map((entry) => entry.code),
          reviewCount: plan.review.length,
          ...(plan.changed.length ? { changedAt: startedAt, changedAtIso: base.checkedAtIso } : {}),
        };
        // Only a real change sends every store to download the catalog again.
        if (plan.changed.length) storesNotTold = true;
        const meta = storesNotTold ? { updatedAt: startedAt, updatedAtIso: base.checkedAtIso } : {};
        await update(ref(database(), STORE_CATALOG_META_PATH), { ...meta, [STATUS_KEY]: lastResult });
        storesNotTold = false;
        for (const entry of plan.changed) log.log?.(`Precios SICAR: ${entry.code} ${entry.field} ${entry.from} -> ${entry.to}`);
        for (const entry of plan.review) log.warn?.(`Precios SICAR: ${entry.code} no se aplico solo (${entry.from} -> ${entry.to}); revisalo y usa el boton si es correcto.`);
        log.log?.(`Precios SICAR: ${plan.changed.length} cambios, ${plan.manual.length} manuales, ${plan.review.length} para revisar.`);
        return lastResult;
      } catch (error) {
        const failedStage = error?.stage || stage;
        log.error?.(`Precios SICAR: fallo la revision (${failedStage}): ${error?.message || error}`);
        // Public node: only where it failed, never the error text.
        lastResult = { ...base, ok: false, failedAt: failedStage };
        await writeStatus(lastResult).catch(() => {});
        return lastResult;
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const initAutoSync = async () => {
    if (timer || firstTimer) return;
    await ensureSession();
    await watchCatalog().catch(() => {});
    firstTimer = setTimeout(() => {
      firstTimer = null;
      runOnce();
      timer = setInterval(runOnce, intervalMs);
    }, firstRunMs);
    log.log?.(`Precios SICAR automaticos para ${branchId}: cada ${Math.round(intervalMs / 60000)} minutos.`);
  };

  const stop = () => {
    clearTimeout(firstTimer);
    clearInterval(timer);
    firstTimer = null;
    timer = null;
    unsubscribe?.();
    unsubscribe = null;
  };

  return { initAutoSync, runOnce, stop, getLastResult: () => lastResult };
};
