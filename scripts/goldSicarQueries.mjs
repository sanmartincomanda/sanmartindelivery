// Miembro Gold: every SICAR query the invoice connector runs, in one place.
//
// Read only. Each statement goes through assertReadOnly (the same guard as the
// diagnostic, scripts/sicarGoldDiagnostico.mjs) before it reaches mysql.exe,
// and the connector runs them with its own read-only MySQL user (csm_gold_ro),
// never root. Nothing here writes to SICAR: changing the customer of an invoice
// (decisions 3, 4 and 11) is blocked until the diagnostic and the accountant
// approve it.
//
// Table and column names:
// - CONFIRMED in this repository: venta(ven_id, fecha, status, cli_id),
//   detallev(ven_id, art_id, importeCon), articulo(art_id, clave, servicio),
//   articuloimpuesto/impuesto (tax rate, as sicarBridgeServer.mjs uses them),
//   cliente(cli_id, clave), cotizacion(cot_id, cli_id, total).
// - TO CONFIRM with the diagnostic report (ids of its sections in brackets).
//   They live in GOLD_SICAR_SCHEMA_DEFAULTS and can be set per branch in
//   sicar.local.json under "goldInvoiceSicar". Live mode refuses to start until
//   "confirmed": true is set there after reading the report.
//     tillColumn            venta column with the till (caja)          [A3, A4, C1]  V1, V12
//     folioColumn           venta column with the printed folio        [A3, A4, D1]  V1, V12
//     lineNetColumn         detallev amount without IVA, after the
//                           line discount (detallecot has importeSin)  [A6]          V4
//     headerDiscountColumn  venta invoice-level discount, and whether
//     headerDiscountIncludesTax  it includes IVA                       [A4, B1]      V1, V4
//     pendingStatuses       statuses other than 1/-1 that can still
//                           turn into a valid sale                     [A8, B3]      V3
//     genericCustomerIds    cli_id of "Público en general"            [F1]          V9
//     quoteLinkColumn       venta column holding the cot_id of the
//                           quote the sale came from                   [A4, A7, E1, E2] V7
//     returns               table(s) of partial returns                [A2, A3, G*]  V5, V6
//   Also from the report: ven_id grows with time [A5, A10], triggers or
//   events that change a sale after it is created [A11, A12] (V8, V11), and
//   the hourly peak per till for the poll size [A9, C2] (V13).
import { assertReadOnly, unescapeBatch } from './sicarGoldDiagnostico.mjs';

const IDENT = /^[A-Za-z_][A-Za-z0-9_$]{0,63}$/;

export const GOLD_SICAR_SCHEMA_DEFAULTS = Object.freeze({
  confirmed: false,
  tillColumn: null,
  folioColumn: null,
  lineNetColumn: 'importeSin',
  headerDiscountColumn: null,
  headerDiscountIncludesTax: true,
  pendingStatuses: [],
  genericCustomerIds: [1],
  quoteLinkColumn: null,
  returns: null,
  // SKUs of "SERVICIO A DOMICILIO" (scripts/sicarQuoteSync.mjs): never earn.
  deliveryCodes: ['00171', '00172', '00247', '00248', '00249'],
});

const identOrNull = (value, label) => {
  if (value == null || value === '') return null;
  if (!IDENT.test(String(value))) throw new Error(`goldInvoiceSicar.${label} no es un nombre de columna válido.`);
  return String(value);
};

const intList = (value, fallback) =>
  Array.isArray(value) ? value.map((entry) => Math.trunc(Number(entry))).filter(Number.isFinite) : fallback;

// Returns: one header table with the document and the sale it belongs to, and
// one line table with the returned amounts. Shape assumed until G* confirms it.
const normalizeReturns = (value) => {
  if (!value || typeof value !== 'object') return null;
  const returns = {
    table: identOrNull(value.table, 'returns.table'),
    docColumn: identOrNull(value.docColumn, 'returns.docColumn'),
    saleColumn: identOrNull(value.saleColumn, 'returns.saleColumn'),
    statusColumn: identOrNull(value.statusColumn, 'returns.statusColumn'),
    validStatus: Number.isFinite(Number(value.validStatus)) ? Number(value.validStatus) : 1,
    lineTable: identOrNull(value.lineTable, 'returns.lineTable'),
    lineDocColumn: identOrNull(value.lineDocColumn, 'returns.lineDocColumn'),
    lineArticleColumn: identOrNull(value.lineArticleColumn || 'art_id', 'returns.lineArticleColumn'),
    lineNetColumn: identOrNull(value.lineNetColumn, 'returns.lineNetColumn'),
  };
  const required = ['table', 'docColumn', 'saleColumn', 'lineTable', 'lineDocColumn', 'lineNetColumn'];
  if (required.some((key) => !returns[key])) throw new Error('goldInvoiceSicar.returns está incompleto.');
  return returns;
};

export const normalizeGoldSicarSchema = (value = {}) => {
  const source = value && typeof value === 'object' ? value : {};
  const defaults = GOLD_SICAR_SCHEMA_DEFAULTS;
  return {
    confirmed: source.confirmed === true,
    tillColumn: identOrNull(source.tillColumn ?? defaults.tillColumn, 'tillColumn'),
    folioColumn: identOrNull(source.folioColumn ?? defaults.folioColumn, 'folioColumn'),
    lineNetColumn: identOrNull(
      Object.hasOwn(source, 'lineNetColumn') ? source.lineNetColumn : defaults.lineNetColumn,
      'lineNetColumn'
    ),
    headerDiscountColumn: identOrNull(source.headerDiscountColumn ?? defaults.headerDiscountColumn, 'headerDiscountColumn'),
    headerDiscountIncludesTax: source.headerDiscountIncludesTax !== false,
    pendingStatuses: intList(source.pendingStatuses, defaults.pendingStatuses).filter((status) => status !== 1 && status !== -1),
    genericCustomerIds: intList(source.genericCustomerIds, defaults.genericCustomerIds),
    quoteLinkColumn: identOrNull(source.quoteLinkColumn ?? defaults.quoteLinkColumn, 'quoteLinkColumn'),
    returns: normalizeReturns(source.returns ?? defaults.returns),
    deliveryCodes: (Array.isArray(source.deliveryCodes) ? source.deliveryCodes : defaults.deliveryCodes)
      .map((code) => String(code || '').trim().toUpperCase())
      .filter(Boolean),
  };
};

// What live mode needs before it may show a QR: the till of each sale and a
// schema someone checked against the diagnostic report.
export const liveSchemaProblems = (schema) => {
  const problems = [];
  if (!schema.confirmed) problems.push('goldInvoiceSicar.confirmed no está en true (revisar el informe de diagnóstico).');
  if (!schema.tillColumn) problems.push('Falta goldInvoiceSicar.tillColumn (columna de la caja, A3/A4/C1).');
  return problems;
};

const col = (name) => `\`${name}\``;
const idList = (ids) => {
  const clean = Array.from(new Set((ids || []).map((id) => Math.trunc(Number(id))).filter((id) => Number.isFinite(id) && id > 0)));
  return clean;
};
const toNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};
const toText = (value) => (value == null ? '' : String(value).trim());

// The bridge's runner (scripts/sicarBridgeServer.mjs) returns the lines of
// `mysql -B -N`: one row per line, tab-separated, with batch escapes.
const splitRow = (line) => String(line).split('\t').map((cell) => unescapeBatch(cell));

export const IN_CHUNK = 200;

export const createGoldSicarSource = ({ runQuery, schema: rawSchema = {}, batchSize = 50 } = {}) => {
  if (typeof runQuery !== 'function') throw new Error('Falta el ejecutor de consultas de SICAR.');
  const schema = normalizeGoldSicarSchema(rawSchema);
  const select = async (sql) => (await runQuery(assertReadOnly(sql))).map(splitRow);

  const chunked = async (ids, build) => {
    const rows = [];
    const clean = idList(ids);
    for (let index = 0; index < clean.length; index += IN_CHUNK) {
      rows.push(...(await select(build(clean.slice(index, index + IN_CHUNK).join(',')))));
    }
    return rows;
  };

  const taxJoin = `LEFT JOIN (
      SELECT ai.art_id, SUM(CASE WHEN COALESCE(imp.status, 1) = 1 AND COALESCE(imp.tras, 0) = 1 AND UPPER(COALESCE(imp.tipoFactor, 'Tasa')) = 'TASA' THEN COALESCE(imp.impuesto, 0) ELSE 0 END) AS taxRatePct
      FROM articuloimpuesto ai INNER JOIN impuesto imp ON imp.imp_id = ai.imp_id GROUP BY ai.art_id
    ) tax ON tax.art_id = dv.art_id`;

  const till = schema.tillColumn ? `COALESCE(v.${col(schema.tillColumn)}, '')` : "''";
  const folio = schema.folioColumn ? `COALESCE(v.${col(schema.folioColumn)}, '')` : "''";
  const discount = schema.headerDiscountColumn ? `ROUND(COALESCE(v.${col(schema.headerDiscountColumn)}, 0), 4)` : '0';
  const quote = schema.quoteLinkColumn ? `COALESCE(v.${col(schema.quoteLinkColumn)}, 0)` : '0';
  const saleSelect = `SELECT v.\`ven_id\`, DATE_FORMAT(v.\`fecha\`, '%Y-%m-%d %H:%i:%s'), v.\`status\`, ${till}, ${folio}, COALESCE(v.\`cli_id\`, 0), COALESCE(c.\`clave\`, ''), ${discount}, ${quote} FROM \`venta\` v LEFT JOIN \`cliente\` c ON c.\`cli_id\` = v.\`cli_id\``;
  const toSale = (row) => ({
    venId: Math.trunc(toNumber(row[0])),
    soldAtText: toText(row[1]),
    status: Math.trunc(toNumber(row[2])),
    tillId: toText(row[3]).toLowerCase(),
    folio: toText(row[4]),
    cliId: Math.trunc(toNumber(row[5])),
    customerCode: toText(row[6]).toUpperCase(),
    headerDiscount: toNumber(row[7]),
    cotId: Math.trunc(toNumber(row[8])),
  });

  return {
    schema,
    capabilities: {
      till: Boolean(schema.tillColumn),
      quoteLink: Boolean(schema.quoteLinkColumn),
      returns: Boolean(schema.returns),
    },

    // Where a fresh activation starts: the newest sale at that moment.
    async maxVenId() {
      const rows = await select('SELECT COALESCE(MAX(`ven_id`), 0) FROM `venta`');
      return Math.trunc(toNumber(rows[0]?.[0]));
    },

    // New sales after the cursor, by primary key: never reads history.
    async salesAfter(cursor, limit = batchSize) {
      const safeCursor = Math.max(0, Math.trunc(toNumber(cursor)));
      const safeLimit = Math.min(500, Math.max(1, Math.trunc(toNumber(limit)) || batchSize));
      return (await select(`${saleSelect} WHERE v.\`ven_id\` > ${safeCursor} ORDER BY v.\`ven_id\` LIMIT ${safeLimit}`)).map(toSale);
    },

    // The same columns for given sales (those first seen in a pending status).
    async salesByIds(venIds) {
      return (await chunked(venIds, (list) => `${saleSelect} WHERE v.\`ven_id\` IN (${list}) ORDER BY v.\`ven_id\``)).map(toSale);
    },

    // Lines of the given sales. netAmount is without IVA: the column the
    // diagnostic confirms, or the tax-included amount divided by the article's
    // tax rate (the same rate the bridge uses for the catalog).
    async saleLines(venIds) {
      const net = schema.lineNetColumn
        ? `ROUND(COALESCE(dv.${col(schema.lineNetColumn)}, 0), 4)`
        : 'ROUND(COALESCE(dv.`importeCon`, 0) / (1 + COALESCE(tax.taxRatePct, 0) / 100), 4)';
      const rows = await chunked(
        venIds,
        (list) =>
          `SELECT dv.\`ven_id\`, ${net}, ROUND(COALESCE(dv.\`importeCon\`, 0), 4), COALESCE(a.\`servicio\`, 0), COALESCE(a.\`clave\`, '') FROM \`detallev\` dv LEFT JOIN \`articulo\` a ON a.\`art_id\` = dv.\`art_id\`${schema.lineNetColumn ? '' : ` ${taxJoin}`} WHERE dv.\`ven_id\` IN (${list})`
      );
      const byVen = new Map();
      rows.forEach((row) => {
        const venId = Math.trunc(toNumber(row[0]));
        const code = toText(row[4]).toUpperCase();
        if (!byVen.has(venId)) byVen.set(venId, []);
        byVen.get(venId).push({
          netAmount: toNumber(row[1]),
          grossAmount: toNumber(row[2]),
          service: toNumber(row[3]) !== 0,
          delivery: schema.deliveryCodes.includes(code),
        });
      });
      return byVen;
    },

    async saleStatuses(venIds) {
      const rows = await chunked(venIds, (list) => `SELECT \`ven_id\`, \`status\` FROM \`venta\` WHERE \`ven_id\` IN (${list})`);
      return new Map(rows.map((row) => [Math.trunc(toNumber(row[0])), Math.trunc(toNumber(row[1]))]));
    },

    // Customer and total of the quotes of active online orders.
    async quoteInfo(cotIds) {
      const rows = await chunked(
        cotIds,
        (list) => `SELECT \`cot_id\`, COALESCE(\`cli_id\`, 0), ROUND(COALESCE(\`total\`, 0), 2) FROM \`cotizacion\` WHERE \`cot_id\` IN (${list})`
      );
      return new Map(
        rows.map((row) => [Math.trunc(toNumber(row[0])), { cliId: Math.trunc(toNumber(row[1])), total: toNumber(row[2]) }])
      );
    },

    // Partial returns of the given sales, with the eligible amount returned
    // (without IVA, services or delivery). Only when the diagnostic shows
    // where SICAR keeps them (V5); otherwise returns are manual adjustments.
    async returnsFor(venIds) {
      const returns = schema.returns;
      if (!returns) return [];
      const statusFilter = returns.statusColumn ? ` AND r.${col(returns.statusColumn)} = ${Math.trunc(returns.validStatus)}` : '';
      const deliveryList = schema.deliveryCodes.map((code) => `'${code.replace(/[^A-Z0-9_-]/g, '')}'`).join(', ') || "''";
      const rows = await chunked(
        venIds,
        (list) =>
          `SELECT r.${col(returns.saleColumn)}, r.${col(returns.docColumn)}, ROUND(COALESCE(SUM(CASE WHEN COALESCE(a.\`servicio\`, 0) = 0 AND UPPER(COALESCE(a.\`clave\`, '')) NOT IN (${deliveryList}) THEN rl.${col(returns.lineNetColumn)} ELSE 0 END), 0), 2) FROM ${col(returns.table)} r INNER JOIN ${col(returns.lineTable)} rl ON rl.${col(returns.lineDocColumn)} = r.${col(returns.docColumn)} LEFT JOIN \`articulo\` a ON a.\`art_id\` = rl.${col(returns.lineArticleColumn)} WHERE r.${col(returns.saleColumn)} IN (${list})${statusFilter} GROUP BY r.${col(returns.saleColumn)}, r.${col(returns.docColumn)}`
      );
      return rows.map((row) => ({
        venId: Math.trunc(toNumber(row[0])),
        docId: toText(row[1]).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60),
        eligibleAmount: toNumber(row[2]),
      }));
    },
  };
};

// The connector's MySQL credentials: its own read-only user, never root.
export const goldMysqlCredentialProblems = (credentials = {}) => {
  const user = String(credentials?.user || '').trim();
  if (!user) return ['Falta goldInvoiceMysql.user (usuario de solo lectura csm_gold_ro).'];
  if (user.toLowerCase() === 'root') return ['El conector no usa root: crear el usuario de solo lectura csm_gold_ro.'];
  return [];
};
