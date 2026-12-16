// Miembro Gold: the SICAR invoice connector (docs/gold-sicar-qr-plan.md, §3, §4, §7, §8).
//
// Loaded by scripts/sicarBridgeServer.mjs on every branch, and off unless
// sicar.local.json says "enableGoldInvoices": true. Two modes:
//
// - shadow (December): reads the new sales, computes eligibility, amount
//   (formula v2) and points, and writes only a local log
//   (tmp/gold-invoice-shadow.{branch}.jsonl) plus daily counters in
//   goldConnectorState/{branch}/shadow, to compare with SICAR's reports. No
//   token, no invoice, no till display: nothing a customer can see.
// - live: per §3 and §4. Each eligible sale becomes goldInvoices/{id} with its
//   token hash in goldInvoiceTokens and its ticket on the till display, in one
//   atomic write. Only while goldInvoiceSettings.enabled is true and the till
//   is in its scope and has a display.
//
// Firebase access is the integrator's own account (role service with
// branchId, decision 17): the rules let it create its branch's invoices and
// write its branch's connector state and displays, nothing else. It never
// credits or takes points: annulments, partial returns and stale claims go to
// the gold-invoice function (actions connector_void, connector_return,
// connector_repair), which checks the same role and branch.
//
// Nothing is skipped: the cursor (tmp/gold-invoice-cursor.{branch}.json)
// advances only after Firebase confirmed the write of an eligible sale. If
// Firebase is down the loop waits; if the process stops, the sale is read
// again and the invoice key ({branch}_{instance}_{ven_id}) prevents a second
// invoice.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { equalTo, get, onValue, orderByChild, query, ref, runTransaction, serverTimestamp, update } from 'firebase/database';
import { mintGoldToken } from '../netlify/functions/_shared/goldInvoiceLedger.mjs';
import {
  GOLD_FORMULA_VERSION,
  GOLD_INVOICE_STATUS,
  GOLD_PATHS,
  buildGoldInvoiceId,
  calculateGoldInvoicePoints,
  computeEligibleAmountV2,
  managuaDayKey,
  normalizeGoldInvoiceSettings,
  roundMoney,
} from '../src/services/goldInvoiceCore.js';
import { normalizeStoreRewardSettings } from '../src/services/storeRewardFormula.js';
import { liveSchemaProblems, normalizeGoldSicarSchema } from './goldSicarQueries.mjs';

export const GOLD_CONNECTOR_VERSION = '2026-12-16';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const GOLD_CONNECTOR_TIMINGS = Object.freeze({
  salesMs: 5 * SECOND, // §3: new sales every 5 s
  statusMs: 60 * SECOND, // §3: annulments and returns every 60 s
  displayMs: 2 * SECOND, // current/queue of each till display
  heartbeatMs: 30 * SECOND, // lastConnectorSyncAt, even without sales
  housekeepingMs: 10 * MINUTE, // prune the displays, expire tickets, repair stale claims
  minShowMs: 20 * SECOND, // §4: minimum on screen
  aloneMs: 3 * MINUTE, // §4: without queue, then the waiting screen
  claimedHoldMs: 4 * SECOND, // §4: "Puntos acreditados"
  recoveredAfterMs: 30 * MINUTE, // decision 8: older sales are listed, never shown by themselves
  pendingStatusMaxMs: DAY, // a sale in a pending status (V3) is watched for a day
  watchDays: 30, // decision 6 proposal: annulments are watched for 30 days
  readTimeoutMs: 15 * SECOND,
  batchSize: 50,
});

const IDENT_TILL = /^[a-z0-9_-]{1,16}$/;
const IDENT_DISPLAY = /^[a-z0-9_-]{1,64}$/;
const toBool = (value) => value === true || String(value ?? '').trim().toLowerCase() === 'true';
const cleanId = (value) => String(value ?? '').trim().toLowerCase();

// ---------------------------------------------------------------------------
// Configuration (sicar.local.json)
// ---------------------------------------------------------------------------
//   "enableGoldInvoices": false,            off unless true
//   "goldInvoiceMode": "shadow",            "shadow" | "live"
//   "goldInvoiceInstanceId": "1",           changes only if SICAR is reinstalled and ven_id restarts
//   "goldInvoiceDisplays": { "3": { "displayId": "granada_caja3", "label": "Granada · Caja 3" } },
//   "goldInvoiceMysql": { "user": "csm_gold_ro", "password": "…" },
//   "goldInvoiceSicar": { …columns confirmed by the diagnostic, see goldSicarQueries.mjs… },
//   "goldInvoiceFunctionUrl": "https://tienda.sanmartinsr.com/.netlify/functions/gold-invoice"
export const readGoldConnectorConfig = (localConfig = {}, branchId = '') => {
  const branch = cleanId(branchId || localConfig.branchId || 'granada');
  const displays = {};
  const rawDisplays = localConfig.goldInvoiceDisplays && typeof localConfig.goldInvoiceDisplays === 'object' ? localConfig.goldInvoiceDisplays : {};
  Object.entries(rawDisplays).forEach(([tillId, entry]) => {
    const till = cleanId(tillId);
    const displayId = cleanId(typeof entry === 'string' ? entry : entry?.displayId);
    if (!IDENT_TILL.test(till) || !IDENT_DISPLAY.test(displayId) || !displayId.startsWith(`${branch}_`)) return;
    displays[till] = {
      displayId,
      label: String((typeof entry === 'object' && entry?.label) || `${branch} · Caja ${till}`).trim().slice(0, 48),
    };
  });
  const instanceId = cleanId(localConfig.goldInvoiceInstanceId || '1');
  return {
    enabled: toBool(localConfig.enableGoldInvoices),
    mode: cleanId(localConfig.goldInvoiceMode) === 'live' ? 'live' : 'shadow',
    branchId: branch,
    instanceId: /^[a-z0-9]{1,8}$/.test(instanceId) ? instanceId : '1',
    displays,
    mysql: {
      user: String(localConfig.goldInvoiceMysql?.user || '').trim(),
      password: String(localConfig.goldInvoiceMysql?.password || ''),
    },
    sicar: normalizeGoldSicarSchema(localConfig.goldInvoiceSicar || {}),
    functionUrl: String(
      localConfig.goldInvoiceFunctionUrl || 'https://tienda.sanmartinsr.com/.netlify/functions/gold-invoice'
    ).trim(),
  };
};

// SICAR keeps the sale time of the PC (Managua, UTC-6, no daylight saving).
export const parseSicarDate = (text) => {
  const match = String(text || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return 0;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  return Date.UTC(year, month - 1, day, hour + 6, minute, second);
};

const withTimeout = (promise, ms, message) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(message), { code: 'FIREBASE_TIMEOUT' })), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

const toIdList = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort((left, right) => Number(left) - Number(right) || left.localeCompare(right))
      .map((key) => String(value[key]))
      .filter(Boolean);
  }
  return [];
};

const DISPLAY_STATUS = {
  [GOLD_INVOICE_STATUS.CLAIMABLE]: 'available',
  [GOLD_INVOICE_STATUS.LINKED_ONLINE]: 'online',
  [GOLD_INVOICE_STATUS.REVIEW]: 'review',
};

const emptyShadowDay = () => ({
  sales: 0,
  inScope: 0,
  eligible: 0,
  points: 0,
  eligibleAmount: 0,
  belowOnePoint: 0,
  online: 0,
  review: 0,
  notValid: 0,
  voidedLater: 0,
});

// ---------------------------------------------------------------------------
// The connector
// ---------------------------------------------------------------------------
export function createGoldInvoiceConnector({
  config,
  source,
  database,
  authenticate,
  getIdToken = async () => '',
  callFunction = null,
  fetchImpl = globalThis.fetch,
  stateDir,
  now = Date.now,
  log = console,
  hooks = {},
  timings: timingOverrides = {},
} = {}) {
  if (!config?.branchId) throw new Error('Falta la sucursal del conector.');
  if (!source || !database || !stateDir || typeof authenticate !== 'function') {
    throw new Error('Faltan SICAR, Firebase, la sesión o la carpeta de estado del conector.');
  }
  const timings = { ...GOLD_CONNECTOR_TIMINGS, ...timingOverrides };
  const { branchId, instanceId, mode } = config;
  const live = mode === 'live';
  const schema = source.schema || config.sicar;
  const statePath = join(stateDir, `gold-invoice-cursor.${branchId}.json`);
  const shadowLogPath = join(stateDir, `gold-invoice-shadow.${branchId}.jsonl`);
  const connectorStatePath = `${GOLD_PATHS.connectorState}/${branchId}`;
  const displayList = Object.entries(config.displays || {}).map(([tillId, entry]) => ({ tillId, ...entry }));
  const displayByTill = new Map(displayList.map((entry) => [entry.tillId, entry]));

  const runtime = {
    settings: normalizeGoldInvoiceSettings(null),
    settingsLoaded: false,
    rewardSettings: normalizeStoreRewardSettings(null),
    rewardLoaded: false,
    serverOffset: 0,
    onlineQuotes: new Map(),
    quotesLoaded: false,
    quoteInfo: new Map(),
    displays: new Map(
      displayList.map((entry) => [
        entry.displayId,
        { ...entry, node: null, loaded: false, current: '', currentSince: 0, queue: [], restored: false },
      ])
    ),
    lastHeartbeatAt: 0,
    lastHousekeepingAt: 0,
    lastError: '',
    busy: false,
    unsubscribers: [],
    timers: [],
    stopped: false,
  };
  let state = null;

  const serverNow = () => now() + runtime.serverOffset;

  // ---------- local state file ----------
  const saveState = () => {
    mkdirSync(stateDir, { recursive: true });
    const temporary = `${statePath}.tmp`;
    writeFileSync(temporary, JSON.stringify(state), 'utf8');
    renameSync(temporary, statePath);
  };

  const loadState = () => {
    if (!existsSync(statePath)) return null;
    try {
      return JSON.parse(readFileSync(statePath, 'utf8'));
    } catch (error) {
      throw new Error(`No se pudo leer ${statePath}: ${error.message}. No se borra: revisarlo a mano.`);
    }
  };

  // A fresh start (first activation, a new mode or a new SICAR instance)
  // begins at the newest sale: no QR for anything sold before (§3).
  const ensureState = async () => {
    if (state) return state;
    const saved = loadState();
    if (saved && saved.branchId === branchId && saved.instanceId === instanceId && saved.mode === mode) {
      state = { tracked: {}, pending: {}, shadowDays: {}, ...saved };
      return state;
    }
    const startVenId = await source.maxVenId();
    state = {
      version: 1,
      branchId,
      instanceId,
      mode,
      startVenId,
      cursor: startVenId,
      activatedAt: now(),
      tracked: {},
      pending: {},
      shadowDays: saved?.shadowDays || {},
      previous: saved ? { mode: saved.mode, instanceId: saved.instanceId, cursor: saved.cursor } : null,
    };
    saveState();
    return state;
  };

  // ---------- Firebase listeners ----------
  const listen = (target, onData) => {
    const unsubscribe = onValue(
      target,
      (snapshot) => onData(snapshot.val()),
      (error) => {
        runtime.lastError = `listener: ${error?.message || error}`;
        log.error?.('Puntos por factura: escucha cancelada', error?.message || error);
      }
    );
    runtime.unsubscribers.push(unsubscribe);
  };

  // Decision 17: only an account with role service and this branch. Any
  // other (an admin session, another branch) is refused before anything runs.
  const assertServiceAccount = async (user) => {
    const uid = String(user?.uid || '');
    if (!uid) throw new Error('El conector no tiene sesión de Firebase.');
    const role = (
      await withTimeout(get(ref(database, `${GOLD_PATHS.userRoles}/${uid}`)), timings.readTimeoutMs, 'Firebase no respondió al revisar la cuenta.')
    ).val() || {};
    if (role.role !== 'service' || cleanId(role.branchId) !== branchId) {
      throw new Error(`La cuenta de Firebase del conector debe tener rol service y sucursal ${branchId} (decisión 17).`);
    }
  };

  const attach = async () => {
    await assertServiceAccount(await authenticate());
    listen(ref(database, '.info/serverTimeOffset'), (value) => {
      runtime.serverOffset = Number(value) || 0;
    });
    listen(ref(database, 'storeRewardSettings'), (value) => {
      runtime.rewardSettings = normalizeStoreRewardSettings(value);
      runtime.rewardLoaded = true;
    });
    // Quotes of this branch's active online orders (§7): small, indexed, branch-only.
    listen(query(ref(database, 'sicarLinkedQuotes'), orderByChild('storeBranchId'), equalTo(branchId)), (value) => {
      const quotes = new Map();
      Object.entries(value || {}).forEach(([orderKey, entry]) => {
        const cotId = Math.trunc(Number(entry?.cotId) || 0);
        if (cotId > 0) {
          quotes.set(orderKey, {
            orderKey,
            cotId,
            orderDate: String(entry?.orderDate || '').slice(0, 10),
            orderRef: Number(entry?.appOrderNumber) > 0 ? `#${Math.trunc(Number(entry.appOrderNumber))}` : '',
          });
        }
      });
      runtime.onlineQuotes = quotes;
      runtime.quotesLoaded = true;
    });
    if (!live) return;
    listen(ref(database, GOLD_PATHS.settings), (value) => {
      runtime.settings = normalizeGoldInvoiceSettings(value);
      runtime.settingsLoaded = true;
    });
    runtime.displays.forEach((display, displayId) => {
      listen(ref(database, `${GOLD_PATHS.displays}/${displayId}`), (value) => {
        display.node = value || null;
        display.loaded = true;
        if (!display.restored) {
          // After a restart the connector takes over what the display shows.
          display.restored = true;
          display.current = String(value?.current || '');
          display.queue = toIdList(value?.queue);
          display.currentSince = now();
        }
      });
    });
  };

  const readyProblems = () => {
    const problems = [];
    if (!runtime.rewardLoaded) problems.push('storeRewardSettings');
    if (!runtime.quotesLoaded) problems.push('sicarLinkedQuotes');
    if (live) {
      if (!runtime.settingsLoaded) problems.push('goldInvoiceSettings');
      runtime.displays.forEach((display, displayId) => {
        if (!display.loaded) problems.push(`goldDisplays/${displayId}`);
      });
    }
    return problems;
  };

  // ---------- evaluation of one sale ----------
  const programOnFor = (tillId) =>
    runtime.settings.enabled === true && runtime.settings.scope?.[branchId]?.[tillId] === true && displayByTill.has(tillId);

  const isGenericCustomer = (cliId) => schema.genericCustomerIds.includes(Math.trunc(Number(cliId) || 0));

  const ensureQuoteInfo = async () => {
    if (schema.quoteLinkColumn) return;
    const missing = [...runtime.onlineQuotes.values()].map((quote) => quote.cotId).filter((cotId) => !runtime.quoteInfo.has(cotId));
    if (!missing.length) return;
    const info = await source.quoteInfo(missing);
    missing.forEach((cotId) => runtime.quoteInfo.set(cotId, info.get(cotId) || { cliId: 0, total: 0 }));
  };

  // §7: a sale that came from an online order never shows a QR. With the
  // quote column (V7) the link is exact; without it, a sale of the same day
  // with the customer or the total of an active online quote goes to review.
  const classifyOnline = (sale, soldAt, lines) => {
    const quotes = [...runtime.onlineQuotes.values()];
    if (schema.quoteLinkColumn) {
      const quote = sale.cotId > 0 ? quotes.find((entry) => entry.cotId === sale.cotId) : null;
      return quote ? { kind: 'linked', orderKey: quote.orderKey, orderRef: quote.orderRef } : { kind: 'none' };
    }
    const day = managuaDayKey(soldAt);
    const gross = roundMoney(lines.reduce((sum, line) => sum + (Number(line.grossAmount) || 0), 0));
    for (const quote of quotes) {
      if (quote.orderDate && quote.orderDate !== day) continue;
      const info = runtime.quoteInfo.get(quote.cotId);
      if (!info) continue;
      const sameCustomer = info.cliId > 0 && !isGenericCustomer(info.cliId) && info.cliId === sale.cliId;
      const sameTotal = info.total > 0 && Math.abs(info.total - gross) <= 0.5;
      if (sameCustomer || sameTotal) return { kind: 'possible', orderKey: quote.orderKey, orderRef: quote.orderRef };
    }
    return { kind: 'none' };
  };

  const evaluateSale = (sale, lines = []) => {
    const soldAt = parseSicarDate(sale.soldAtText);
    const tillId = cleanId(sale.tillId);
    const display = displayByTill.get(tillId) || null;
    const base = { sale, soldAt, tillId, display };
    if (sale.status === -1) return { ...base, kind: 'voided_at_detection' };
    if (sale.status !== 1) {
      return { ...base, kind: schema.pendingStatuses.includes(sale.status) ? 'pending_status' : 'not_valid' };
    }
    const inScope = live ? programOnFor(tillId) : Boolean(display);
    const netTotal = lines.reduce((sum, line) => sum + (Number(line.netAmount) || 0), 0);
    const grossTotal = lines.reduce((sum, line) => sum + (Number(line.grossAmount) || 0), 0);
    const discount = Number(sale.headerDiscount) || 0;
    const headerDiscount =
      schema.headerDiscountIncludesTax && grossTotal > 0 ? roundMoney((discount * netTotal) / grossTotal) : roundMoney(discount);
    const { eligibleAmount, basis } = computeEligibleAmountV2(lines, { headerDiscount });
    const formula = calculateGoldInvoicePoints(eligibleAmount, runtime.rewardSettings);
    const computed = { ...base, inScope, eligibleAmount, basis, ...formula };
    if (!inScope) return { ...computed, kind: live && !runtime.settings.enabled ? 'program_off' : 'out_of_scope' };
    if (live && runtime.settings.activationAt > 0 && soldAt > 0 && soldAt < runtime.settings.activationAt) {
      return { ...computed, kind: 'before_activation' };
    }
    if (formula.points < 1) return { ...computed, kind: 'below_one_point' };
    const online = classifyOnline(sale, soldAt, lines);
    const isGeneric = isGenericCustomer(sale.cliId) || !sale.customerCode;
    const customer = { cliId: Math.trunc(Number(sale.cliId) || 0), code: isGeneric ? '' : sale.customerCode.slice(0, 40), isGeneric };
    let status = GOLD_INVOICE_STATUS.CLAIMABLE;
    let reviewReason = '';
    if (online.kind === 'linked') status = GOLD_INVOICE_STATUS.LINKED_ONLINE;
    else if (online.kind === 'possible') {
      status = GOLD_INVOICE_STATUS.REVIEW;
      reviewReason = 'possible_online_order';
    } else if (!isGeneric && !/^TV-/.test(customer.code)) {
      // A named SICAR customer without a store code can never be matched to
      // an account (decision 5): no QR that nobody could use.
      status = GOLD_INVOICE_STATUS.REVIEW;
      reviewReason = 'named_customer_without_store_code';
    }
    return { ...computed, kind: 'register', status, reviewReason, online, customer };
  };

  // ---------- live: register one invoice ----------
  const registerInvoice = async (evaluation) => {
    const { sale, soldAt, tillId, display } = evaluation;
    const invoiceId = buildGoldInvoiceId({ branchId, instanceId, venId: sale.venId });
    const existing = await withTimeout(
      get(ref(database, `${GOLD_PATHS.invoices}/${invoiceId}`)),
      timings.readTimeoutMs,
      'Firebase no respondió al revisar la factura.'
    );
    if (existing.exists()) {
      // Written before a restart that lost the confirmation: never a second
      // invoice or token. Its ticket goes back in line if it never got there.
      const displayId = existing.val()?.displayId || '';
      const display = runtime.displays.get(displayId);
      if (display && isShowable(ticketOf(display, invoiceId))) enqueue(displayId, invoiceId);
      return { invoiceId, already: true, status: existing.val()?.status || '', displayId };
    }
    const at = Math.trunc(serverNow());
    const recovered = soldAt > 0 && now() - soldAt > timings.recoveredAfterMs;
    const { status } = evaluation;
    const minted = status === GOLD_INVOICE_STATUS.CLAIMABLE ? mintGoldToken() : null;
    const reference = String(sale.folio || sale.venId).slice(0, 24);
    const invoice = {
      branchId,
      instanceId,
      tillId,
      venId: String(sale.venId),
      reference,
      sicarDate: String(sale.soldAtText || '').slice(0, 25),
      soldAt,
      detectedAt: at,
      generatedAt: at,
      status,
      eligibleAmount: evaluation.eligibleAmount,
      amountBasis: evaluation.basis,
      points: evaluation.points,
      formulaVersion: GOLD_FORMULA_VERSION,
      amountPerPoint: evaluation.amountPerPoint,
      pointsPerAmount: evaluation.pointsPerAmount,
      sicarCustomer: evaluation.customer,
      displayId: display.displayId,
      source: 'connector',
      connectorVersion: GOLD_CONNECTOR_VERSION,
      ...(minted ? { tokenHash: minted.tokenHash } : {}),
      ...(recovered ? { recovered: true, recoveredAt: at } : {}),
      ...(evaluation.online.kind !== 'none' && evaluation.online.orderKey ? { orderKey: evaluation.online.orderKey } : {}),
      ...(evaluation.online.orderRef ? { orderRef: evaluation.online.orderRef } : {}),
      ...(evaluation.reviewReason ? { reviewReason: evaluation.reviewReason } : {}),
    };
    const ticket = {
      ref: reference,
      soldAt,
      eligibleAmount: evaluation.eligibleAmount,
      points: evaluation.points,
      status: DISPLAY_STATUS[status],
      generatedAt: at,
      expiresAt: at + runtime.settings.qrValidityHours * HOUR,
      ...(minted ? { token: minted.token } : {}),
      ...(recovered ? { recovered: true, recoveredAt: at } : {}),
      ...(status === GOLD_INVOICE_STATUS.LINKED_ONLINE && evaluation.online.orderRef ? { orderRef: evaluation.online.orderRef } : {}),
    };
    const updates = {
      [`${GOLD_PATHS.invoices}/${invoiceId}`]: invoice,
      [`${GOLD_PATHS.displays}/${display.displayId}/tickets/${invoiceId}`]: ticket,
    };
    if (minted) updates[`${GOLD_PATHS.tokens}/${minted.tokenHash}`] = { invoiceId, createdAt: at };
    await hooks.beforeWrite?.({ invoiceId, sale });
    // Waits for the server, however long Firebase is away: the cursor stays put meanwhile.
    await update(ref(database), updates);
    await hooks.afterWrite?.({ invoiceId, sale });
    // A write that waited past the window is listed, never shown by itself.
    const lateRecovered = !recovered && soldAt > 0 && now() - soldAt > timings.recoveredAfterMs;
    if (lateRecovered) {
      await update(ref(database, `${GOLD_PATHS.displays}/${display.displayId}/tickets/${invoiceId}`), {
        recovered: true,
        recoveredAt: Math.trunc(serverNow()),
      });
    }
    if (!recovered && !lateRecovered && (status === GOLD_INVOICE_STATUS.CLAIMABLE || status === GOLD_INVOICE_STATUS.LINKED_ONLINE)) {
      enqueue(display.displayId, invoiceId);
    }
    return { invoiceId, already: false, status, displayId: display.displayId, recovered: recovered || lateRecovered };
  };

  const track = (sale, result, evaluation) => {
    state.tracked[String(sale.venId)] = {
      invoiceId: result.invoiceId,
      displayId: result.displayId || evaluation.display?.displayId || '',
      tillId: evaluation.tillId,
      registeredAt: Math.trunc(serverNow()),
      status: result.status,
      voidSeen: false,
      voidReported: false,
      returns: {},
      pendingReturns: {},
    };
  };

  // ---------- shadow ----------
  const shadowRecord = (evaluation) => {
    const { sale, soldAt } = evaluation;
    const day = managuaDayKey(soldAt || serverNow());
    const counters = (state.shadowDays[day] ||= emptyShadowDay());
    counters.sales += 1;
    if (evaluation.inScope) counters.inScope += 1;
    let outcome = evaluation.kind;
    if (evaluation.kind === 'register') {
      outcome = evaluation.status;
      if (evaluation.status === GOLD_INVOICE_STATUS.CLAIMABLE) {
        counters.eligible += 1;
        counters.points += evaluation.points;
        counters.eligibleAmount = roundMoney(counters.eligibleAmount + evaluation.eligibleAmount);
      } else if (evaluation.status === GOLD_INVOICE_STATUS.LINKED_ONLINE) counters.online += 1;
      else counters.review += 1;
      state.tracked[String(sale.venId)] = { shadow: true, registeredAt: Math.trunc(serverNow()), day, voidSeen: false };
    } else if (evaluation.kind === 'below_one_point') counters.belowOnePoint += 1;
    else if (['voided_at_detection', 'not_valid', 'pending_status'].includes(evaluation.kind)) counters.notValid += 1;
    // No names, codes or tokens: numbers only, to compare with SICAR.
    const line = {
      at: new Date(now()).toISOString(),
      venId: sale.venId,
      soldAt: sale.soldAtText,
      tillId: evaluation.tillId || null,
      sicarStatus: sale.status,
      inScope: Boolean(evaluation.inScope),
      outcome,
      reviewReason: evaluation.reviewReason || undefined,
      eligibleAmount: evaluation.eligibleAmount ?? null,
      points: evaluation.points ?? null,
      basis: evaluation.basis || null,
      customer: evaluation.customer ? (evaluation.customer.isGeneric ? 'generic' : 'named') : undefined,
    };
    mkdirSync(stateDir, { recursive: true });
    appendFileSync(shadowLogPath, `${JSON.stringify(line)}\n`, 'utf8');
  };

  const shadowStatePatch = () => {
    const days = Object.keys(state.shadowDays).sort().slice(-14);
    // Keep 40 days locally, the last 14 in Firebase.
    Object.keys(state.shadowDays)
      .sort()
      .slice(0, -40)
      .forEach((day) => delete state.shadowDays[day]);
    return { days: Object.fromEntries(days.map((day) => [day, state.shadowDays[day]])), updatedAt: serverTimestamp() };
  };

  // ---------- connector state and heartbeat ----------
  const connectorStatePatch = () => ({
    mode,
    instanceId,
    startVenId: state.startVenId,
    cursor: state.cursor,
    activatedAt: state.activatedAt,
    connectorVersion: GOLD_CONNECTOR_VERSION,
    lastHeartbeatAt: serverTimestamp(),
    lastSaleReadAt: serverTimestamp(),
    lastError: runtime.lastError ? runtime.lastError.slice(0, 300) : null,
    ...(live ? {} : { shadow: shadowStatePatch() }),
  });

  // After every successful SICAR read: the cursor mirror, and at most every
  // 30 s the heartbeat of the connector and of each display (§4).
  const writeHeartbeat = async ({ force = false } = {}) => {
    if (!force && now() - runtime.lastHeartbeatAt < timings.heartbeatMs) return false;
    const updates = {};
    Object.entries(connectorStatePatch()).forEach(([key, value]) => {
      updates[`${connectorStatePath}/${key}`] = value;
    });
    if (live) {
      runtime.displays.forEach((display, displayId) => {
        const prefix = `${GOLD_PATHS.displays}/${displayId}`;
        updates[`${prefix}/branchId`] = branchId;
        updates[`${prefix}/tillId`] = display.tillId;
        updates[`${prefix}/label`] = display.label;
        updates[`${prefix}/programEnabled`] = programOnFor(display.tillId);
        updates[`${prefix}/lastConnectorSyncAt`] = serverTimestamp();
      });
    }
    await update(ref(database), updates);
    runtime.lastHeartbeatAt = now();
    return true;
  };

  // ---------- displays (§4): current and queue ----------
  const isShowable = (ticket) => {
    if (!ticket || ticket.recovered === true) return false;
    if (ticket.status === 'online') return true;
    if (ticket.status !== 'available' || !ticket.token) return false;
    return !(Number(ticket.expiresAt) > 0 && serverNow() >= Number(ticket.expiresAt));
  };

  const enqueue = (displayId, invoiceId) => {
    const display = runtime.displays.get(displayId);
    if (!display || display.current === invoiceId || display.queue.includes(invoiceId)) return;
    display.queue.push(invoiceId);
  };

  // Tickets the connector just wrote may not be in the snapshot yet.
  const ticketOf = (display, invoiceId) => display.node?.tickets?.[invoiceId] || null;

  const evaluateDisplay = (display) => {
    const t = now();
    let { current, queue, currentSince } = display;
    const currentTicket = current ? ticketOf(display, current) : null;
    const holding =
      currentTicket?.status === 'claimed' && serverNow() - (Number(currentTicket.claimedAt) || 0) < timings.claimedHoldMs;
    if (!holding) {
      if (current && !isShowable(currentTicket)) current = '';
      queue = queue.filter((id, index) => id !== current && queue.indexOf(id) === index && isShowable(ticketOf(display, id)));
      if (!current) {
        if (queue.length) {
          current = queue.shift();
          currentSince = t;
        }
      } else if (queue.length && t - currentSince >= timings.minShowMs) {
        current = queue.shift();
        currentSince = t;
      } else if (!queue.length && t - currentSince >= timings.aloneMs) {
        current = '';
      }
    }
    const changed = current !== display.current || queue.join('|') !== display.queue.join('|');
    const wasChanged = changed || current !== String(display.node?.current || '') || queue.join('|') !== toIdList(display.node?.queue).join('|');
    display.current = current;
    display.queue = queue;
    display.currentSince = currentSince;
    return wasChanged;
  };

  const syncDisplays = async () => {
    for (const [displayId, display] of runtime.displays) {
      if (!display.loaded) continue;
      if (!evaluateDisplay(display)) continue;
      await update(ref(database, `${GOLD_PATHS.displays}/${displayId}`), {
        branchId,
        tillId: display.tillId,
        current: display.current || null,
        queue: display.queue.length ? display.queue : null,
      });
    }
  };

  // Tickets of today and yesterday only; an available ticket past its
  // validity turns expired and loses its token. The expiry is a transaction
  // on the server's copy: an administrator may have just recovered the
  // ticket with a new QR (gold-invoice adminRecover), and the listener's copy
  // can still show the old expiresAt.
  const expireTicket = (ticketPath, at) =>
    runTransaction(ref(database, ticketPath), (ticket) => {
      if (ticket == null) return null;
      if (ticket.status !== 'available' || !(Number(ticket.expiresAt) > 0) || at < Number(ticket.expiresAt)) return ticket;
      const { token, ...rest } = ticket;
      return { ...rest, status: 'expired' };
    });

  const housekeepDisplays = async () => {
    const at = serverNow();
    const yesterday = managuaDayKey(at - DAY);
    for (const [displayId, display] of runtime.displays) {
      const tickets = display.node?.tickets || {};
      const updates = {};
      const expiring = [];
      Object.entries(tickets).forEach(([invoiceId, ticket]) => {
        const day = managuaDayKey(Number(ticket?.soldAt) || Number(ticket?.generatedAt) || 0);
        if (day < yesterday) updates[`tickets/${invoiceId}`] = null;
        else if (ticket?.status === 'available' && Number(ticket.expiresAt) > 0 && at >= Number(ticket.expiresAt)) {
          expiring.push(invoiceId);
        }
      });
      if (Object.keys(updates).length) await update(ref(database, `${GOLD_PATHS.displays}/${displayId}`), updates);
      for (const invoiceId of expiring) {
        await expireTicket(`${GOLD_PATHS.displays}/${displayId}/tickets/${invoiceId}`, at);
      }
    }
  };

  // ---------- the gold-invoice function (annulments, returns, repairs) ----------
  const callConnectorAction = async (body) => {
    if (callFunction) return callFunction(body);
    const idToken = await getIdToken();
    const response = await fetchImpl(config.functionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20 * SECOND),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(data?.error || `gold-invoice respondió ${response.status}`), { code: data?.code, status: response.status });
    }
    return data;
  };

  const setTicket = async (entry, patch) => {
    const display = runtime.displays.get(entry.displayId);
    if (!display || !ticketOf(display, entry.invoiceId)) return;
    await update(ref(database, `${GOLD_PATHS.displays}/${entry.displayId}/tickets/${entry.invoiceId}`), patch);
  };

  // ---------- passes ----------
  const exclusive = async (fn) => {
    if (runtime.busy) return { skipped: 'busy' };
    runtime.busy = true;
    try {
      return await fn();
    } finally {
      runtime.busy = false;
    }
  };

  const recordError = (error, where) => {
    runtime.lastError = `${where}: ${error?.message || error}`;
    log.error?.(`Puntos por factura (${where}):`, error?.message || error);
    // Never awaited: with Firebase away it would wait like every other write.
    update(ref(database, connectorStatePath), { lastError: runtime.lastError.slice(0, 300), lastErrorAt: serverTimestamp() }).catch(() => {});
  };

  const runSalesPass = async () => {
    await ensureState();
    const problems = readyProblems();
    if (problems.length) return { waiting: problems };
    const sales = await source.salesAfter(state.cursor, timings.batchSize);
    let processed = 0;
    let registered = 0;
    if (sales.length) {
      const needLines = sales.filter((sale) => sale.status === 1).map((sale) => sale.venId);
      const lines = needLines.length ? await source.saleLines(needLines) : new Map();
      await ensureQuoteInfo();
      for (const sale of sales) {
        const evaluation = evaluateSale(sale, lines.get(sale.venId) || []);
        if (!live) {
          shadowRecord(evaluation);
        } else if (evaluation.kind === 'register') {
          const result = await registerInvoice(evaluation);
          track(sale, result, evaluation);
          registered += result.already ? 0 : 1;
        } else if (evaluation.kind === 'pending_status') {
          state.pending[String(sale.venId)] = { firstSeenAt: now(), status: sale.status };
        }
        state.cursor = Math.max(state.cursor, sale.venId);
        processed += 1;
        // After every confirmed invoice; the skipped sales between them are
        // simply read again after a crash.
        if (live && evaluation.kind === 'register') saveState();
      }
      saveState();
    }
    runtime.lastError = '';
    await writeHeartbeat({ force: processed > 0 });
    if (live) await syncDisplays();
    return { processed, registered, cursor: state.cursor };
  };

  const runStatusPass = async () => {
    await ensureState();
    if (readyProblems().length) return { waiting: readyProblems() };
    const at = serverNow();
    // Forget what is past the watch window (decision 6: 30 days).
    Object.entries(state.tracked).forEach(([venId, entry]) => {
      if (at - (Number(entry.registeredAt) || 0) > timings.watchDays * DAY) delete state.tracked[venId];
    });
    const trackedIds = Object.keys(state.tracked).map(Number);
    const pendingIds = Object.keys(state.pending).map(Number);
    const statuses = await source.saleStatuses([...trackedIds, ...pendingIds]);
    let voids = 0;
    Object.entries(state.tracked).forEach(([venId, entry]) => {
      if (statuses.get(Number(venId)) === -1 && !entry.voidSeen) {
        entry.voidSeen = true;
        entry.voidSeenAt = Math.trunc(at);
        voids += 1;
        if (entry.shadow && state.shadowDays[entry.day]) state.shadowDays[entry.day].voidedLater += 1;
      }
    });
    if (live && source.capabilities?.returns) {
      const open = Object.entries(state.tracked)
        .filter(([, entry]) => !entry.voidSeen && !entry.shadow)
        .map(([venId]) => Number(venId));
      for (const row of open.length ? await source.returnsFor(open) : []) {
        const entry = state.tracked[String(row.venId)];
        if (!entry || !row.docId || !(row.eligibleAmount > 0) || entry.returns?.[row.docId]) continue;
        entry.pendingReturns ||= {};
        entry.pendingReturns[row.docId] = roundMoney(row.eligibleAmount);
      }
    }
    // Sales first seen in a pending status (V3): registered once they are valid.
    const nowLocal = now();
    const becameValid = [];
    Object.entries(state.pending).forEach(([venId, entry]) => {
      const status = statuses.get(Number(venId));
      if (status === 1) becameValid.push(Number(venId));
      if (status === 1 || status === -1 || nowLocal - (Number(entry.firstSeenAt) || 0) > timings.pendingStatusMaxMs) {
        delete state.pending[venId];
      }
    });
    saveState();
    if (!live) {
      await writeHeartbeat({ force: voids > 0 });
      return { voids, live: false };
    }

    let unreported = 0;
    for (const entry of Object.values(state.tracked)) {
      if (entry.voidSeen && !entry.voidReported) {
        await setTicket(entry, { status: 'voided', token: null });
        const display = runtime.displays.get(entry.displayId);
        if (display) {
          display.queue = display.queue.filter((id) => id !== entry.invoiceId);
          if (display.current === entry.invoiceId) display.current = '';
        }
        try {
          await callConnectorAction({ action: 'connector_void', invoiceId: entry.invoiceId });
          entry.voidReported = true;
          entry.status = GOLD_INVOICE_STATUS.VOIDED;
          saveState();
        } catch (error) {
          unreported += 1;
          recordError(error, `anulación ${entry.invoiceId}`);
        }
      }
      for (const [docId, eligibleAmount] of Object.entries(entry.pendingReturns || {})) {
        try {
          const result = await callConnectorAction({ action: 'connector_return', invoiceId: entry.invoiceId, docId, eligibleAmount });
          entry.returns[docId] = true;
          delete entry.pendingReturns[docId];
          if (result.status === GOLD_INVOICE_STATUS.RETURNED) await setTicket(entry, { status: 'voided', token: null });
          else if (result.status === GOLD_INVOICE_STATUS.CLAIMABLE) await setTicket(entry, { points: Math.trunc(Number(result.points) || 0) });
          saveState();
        } catch (error) {
          recordError(error, `devolución ${entry.invoiceId}/${docId}`);
        }
      }
    }
    if (becameValid.length) {
      const sales = await source.salesByIds(becameValid);
      const lines = await source.saleLines(sales.map((sale) => sale.venId));
      await ensureQuoteInfo();
      for (const sale of sales) {
        const evaluation = evaluateSale(sale, lines.get(sale.venId) || []);
        if (evaluation.kind !== 'register') continue;
        track(sale, await registerInvoice(evaluation), evaluation);
        saveState();
      }
    }
    // The claim refuses invoices while this is stale: only when every
    // annulment reached the function do claims trust the connector again.
    if (!unreported) {
      await update(ref(database, connectorStatePath), { lastStatusCheckAt: serverTimestamp() });
    }
    await syncDisplays();
    return { voids, unreported, becameValid: becameValid.length };
  };

  const runHousekeeping = async () => {
    if (!live) return { live: false };
    await housekeepDisplays();
    let repaired = 0;
    try {
      repaired = Number((await callConnectorAction({ action: 'connector_repair' }))?.repaired) || 0;
    } catch (error) {
      recordError(error, 'reparación de reclamos');
    }
    runtime.lastHousekeepingAt = now();
    return { repaired };
  };

  const guarded = (name, fn) => async () => {
    try {
      return await exclusive(fn);
    } catch (error) {
      recordError(error, name);
      return { error: error?.message || String(error) };
    }
  };

  const api = {
    config,
    get state() {
      return state;
    },
    runtime,
    attach,
    evaluateSale,
    runSalesOnce: guarded('ventas', runSalesPass),
    runStatusOnce: guarded('estados', runStatusPass),
    runDisplayOnce: guarded('pantalla', async () => {
      if (live) await syncDisplays();
      return { live };
    }),
    runHousekeepingOnce: guarded('limpieza', runHousekeeping),
    async start() {
      if (!config.enabled) return false;
      if (live) {
        const problems = liveSchemaProblems(schema);
        if (problems.length) throw new Error(problems.join(' '));
      }
      await attach();
      const every = (ms, fn) => runtime.timers.push(setInterval(fn, ms));
      every(timings.salesMs, api.runSalesOnce);
      every(timings.statusMs, api.runStatusOnce);
      if (live) {
        every(timings.displayMs, api.runDisplayOnce);
        every(timings.housekeepingMs, api.runHousekeepingOnce);
      }
      log.log?.(`Puntos por factura: conector ${mode} activo para ${branchId}.`);
      return true;
    },
    stop() {
      runtime.stopped = true;
      runtime.timers.forEach((timer) => clearInterval(timer));
      runtime.timers = [];
      runtime.unsubscribers.forEach((unsubscribe) => unsubscribe());
      runtime.unsubscribers = [];
    },
  };
  return api;
}
