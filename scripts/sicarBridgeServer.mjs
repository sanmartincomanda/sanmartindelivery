import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSicarClientSyncManager } from './sicarClientSync.mjs';
import { createOrderArchiveManager } from './orderArchiveManager.mjs';
import { createSicarQuoteSyncManager } from './sicarQuoteSync.mjs';
import { createStoreRewardsSyncManager } from './storeRewardsSync.mjs';
import { createStoreWelcomeCouponSyncManager } from './storeWelcomeCouponSync.mjs';
import { createSicarPriceSyncManager } from './sicarPriceSync.mjs';
import { createGoldInvoiceConnector, readGoldConnectorConfig } from './goldInvoiceConnector.mjs';
import { createGoldSicarSource, goldMysqlCredentialProblems, liveSchemaProblems } from './goldSicarQueries.mjs';
import {
  createScriptFirebaseSession,
  ensureAuthenticatedFirebaseSession,
  getAuthenticatedFirebaseDatabase,
} from './firebaseScriptAuth.mjs';
import { getCrmDashboardSnapshot } from './crmAnalytics.mjs';
import {
  SICAR_MIN_OVERALL_SHARE_PCT,
  SICAR_SPECIAL_SKU_OVERRIDES,
  SICAR_SYNC_DEPARTMENTS,
  SICAR_SYNC_THRESHOLD_PCT,
  getSicarDepartmentConfig,
} from '../src/data/sicarCatalogRules.js';
import {
  getForcedSicarSubcategories,
  normalizeStoreSubcategory,
} from '../src/data/storeSubcategoryRules.js';

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = resolve(scriptPath, '..', '..');
const cwd = process.cwd();
const localConfigCandidates = [
  resolve(repoRoot, 'sicar.local.json'),
  resolve(cwd, 'sicar.local.json'),
];
const localConfigPath = localConfigCandidates.find((candidate) => existsSync(candidate)) || '';
const localConfig = localConfigPath
  ? JSON.parse(readFileSync(localConfigPath, 'utf8'))
  : {};

const bridgeConfig = {
  branchId: String(process.env.SICAR_BRANCH_ID || localConfig.branchId || 'granada').trim().toLowerCase(),
  host: process.env.SICAR_MYSQL_HOST || localConfig.host || '127.0.0.1',
  port: Number(process.env.SICAR_MYSQL_PORT || localConfig.port || 3307),
  database: process.env.SICAR_MYSQL_DATABASE || localConfig.database || 'sicar',
  user: process.env.SICAR_MYSQL_USER || localConfig.user || 'root',
  password: process.env.SICAR_MYSQL_PASSWORD || localConfig.password || '',
  mysqlExePath:
    process.env.SICAR_MYSQL_EXE_PATH ||
    localConfig.mysqlExePath ||
    'C:\\Program Files (x86)\\SICAR-S-131AB\\MySQL\\MySQL Server 5.6\\bin\\mysql.exe',
  bridgePort: Number(process.env.SICAR_BRIDGE_PORT || localConfig.bridgePort || 3077),
  bindHost: String(process.env.SICAR_BRIDGE_BIND_HOST || localConfig.bindHost || '127.0.0.1').trim(),
  apiKey: String(process.env.SICAR_API_KEY || localConfig.apiKey || '').trim(),
  enableClientSync:
    String(process.env.SICAR_ENABLE_CLIENT_SYNC ?? localConfig.enableClientSync ?? 'true')
      .trim()
      .toLowerCase() !== 'false',
  enableBackgroundSync:
    String(process.env.SICAR_ENABLE_BACKGROUND_SYNC ?? localConfig.enableBackgroundSync ?? 'true')
      .trim()
      .toLowerCase() !== 'false',
  enableQuoteSync:
    String(process.env.SICAR_ENABLE_QUOTE_SYNC ?? localConfig.enableQuoteSync ?? 'true')
      .trim()
      .toLowerCase() !== 'false',
  // Store prices from SICAR every 30 minutes (scripts/sicarPriceSync.mjs).
  // Granada only; "enablePriceSync": false in sicar.local.json turns it off.
  enablePriceSync:
    String(process.env.SICAR_ENABLE_PRICE_SYNC ?? localConfig.enablePriceSync ?? 'true')
      .trim()
      .toLowerCase() !== 'false',
};

const ENABLE_SICAR_QUOTE_SYNC = bridgeConfig.enableBackgroundSync && bridgeConfig.enableQuoteSync;
// Miembro Gold, puntos por factura: off unless sicar.local.json has
// "enableGoldInvoices": true (scripts/goldInvoiceConnector.mjs). A mistake in
// its settings turns it off; it never stops the rest of the integrator.
let goldInvoiceConfig = { enabled: false };
try {
  goldInvoiceConfig = readGoldConnectorConfig(localConfig, bridgeConfig.branchId);
} catch (error) {
  console.error(`Puntos por factura (Miembro Gold) apagado por configuracion invalida: ${error?.message || error}`);
}
const IS_PRIMARY_GLOBAL_SYNC_BRANCH = bridgeConfig.branchId === 'granada';
const TRUSTED_PUBLIC_BRIDGE_HOSTS = ['sanmartinsr.com', 'verdant-youtiao-5cd9d3.netlify.app'];

const sqlEscape = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const isLocalBridgeHostname = (hostname = '') => {
  const cleanHost = String(hostname || '').trim().toLowerCase();

  if (!cleanHost) {
    return false;
  }

  if (cleanHost === 'localhost' || cleanHost === '127.0.0.1' || cleanHost === '::1') {
    return true;
  }

  if (/^10\.\d+\.\d+\.\d+$/.test(cleanHost)) {
    return true;
  }

  if (/^192\.168\.\d+\.\d+$/.test(cleanHost)) {
    return true;
  }

  const match = cleanHost.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (match) {
    const secondOctet = Number(match[1] || 0);
    return secondOctet >= 16 && secondOctet <= 31;
  }

  return false;
};

const isTrustedPublicBridgeHostname = (hostname = '') => {
  const cleanHost = String(hostname || '').trim().toLowerCase();
  if (!cleanHost) {
    return false;
  }

  return TRUSTED_PUBLIC_BRIDGE_HOSTS.some(
    (trustedHost) => cleanHost === trustedHost || cleanHost.endsWith(`.${trustedHost}`)
  );
};

const resolveCorsHeaders = (request) => {
  const origin = String(request?.headers?.origin || '').trim();

  if (!origin) {
    return {};
  }

  try {
    const originUrl = new URL(origin);
    if (!['http:', 'https:'].includes(originUrl.protocol)) {
      return null;
    }

    if (!isLocalBridgeHostname(originUrl.hostname) && !isTrustedPublicBridgeHostname(originUrl.hostname)) {
      return null;
    }

    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-SanMartin-Api-Key',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };
  } catch (error) {
    return null;
  }
};

const json = (statusCode, payload) => ({
  statusCode,
  body: JSON.stringify(payload, null, 2),
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  },
});

const text = (statusCode, payload) => ({
  statusCode,
  body: payload,
  headers: {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  },
});

const writeResponse = (request, response, result) => {
  const corsHeaders = resolveCorsHeaders(request);

  if (corsHeaders === null) {
    response.writeHead(403, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(
      JSON.stringify(
        {
          ok: false,
          error: 'Origen no permitido para usar el puente local de SICAR.',
        },
        null,
        2
      )
    );
    return;
  }

  response.writeHead(result.statusCode, {
    ...result.headers,
    ...corsHeaders,
  });
  response.end(result.body);
};

const pad = (value) => String(value).padStart(2, '0');

const formatDate = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const getWindowDates = () => {
  const now = new Date();
  const start = new Date(now);
  start.setMonth(start.getMonth() - 3);
  const endExclusive = new Date(now);
  endExclusive.setDate(endExclusive.getDate() + 1);
  return {
    startDate: formatDate(start),
    endExclusiveDate: formatDate(endExclusive),
    endInclusiveDate: formatDate(now),
  };
};

const getRecentDaysWindowDates = (daysBack = 30) => {
  const safeDays = Math.max(1, Number(daysBack || 30));
  const now = new Date();
  const start = new Date(now);
  start.setDate(start.getDate() - safeDays);
  const endExclusive = new Date(now);
  endExclusive.setDate(endExclusive.getDate() + 1);

  return {
    daysBack: safeDays,
    startDate: formatDate(start),
    endExclusiveDate: formatDate(endExclusive),
    endInclusiveDate: formatDate(now),
  };
};

const getMimeTypeFromHex = (hex = '') => {
  const signature = String(hex || '').toUpperCase();
  if (signature.startsWith('89504E47')) {
    return 'image/png';
  }
  if (signature.startsWith('FFD8FF')) {
    return 'image/jpeg';
  }
  if (signature.startsWith('47494638')) {
    return 'image/gif';
  }
  if (signature.startsWith('52494646')) {
    return 'image/webp';
  }
  return 'application/octet-stream';
};

const normalizeStoreUnit = (value = '') => {
  const unit = String(value || '').trim().toUpperCase();
  if (unit.includes('LB')) {
    return 'lb';
  }
  return 'unidad';
};

const splitIntoChunks = (items = [], size = 1) => {
  const source = Array.isArray(items) ? items : [];
  const chunkSize = Math.max(1, Number(size || 1));
  const chunks = [];

  for (let index = 0; index < source.length; index += chunkSize) {
    chunks.push(source.slice(index, index + chunkSize));
  }

  return chunks;
};

const resolveRowDepartment = (row) => {
  const override = SICAR_SPECIAL_SKU_OVERRIDES[row.code] || null;
  const departmentName = override?.sicarDepartment || row.sicarDepartment;
  const departmentConfig = getSicarDepartmentConfig(departmentName);
  if (!departmentConfig) {
    return null;
  }

  return {
    override,
    departmentName,
    departmentConfig,
  };
};

// `credentials` (optional): another MySQL user for this query, such as the
// read-only user of the Gold connector. Its password goes in MYSQL_PWD, not
// on the command line. Without it, the integrator's usual user as before.
const runMysqlQuery = (query, { credentials = null } = {}) =>
  new Promise((resolvePromise, rejectPromise) => {
    if (!existsSync(bridgeConfig.mysqlExePath)) {
      rejectPromise(new Error(`No se encontro mysql.exe en ${bridgeConfig.mysqlExePath}`));
      return;
    }

    const args = [
      '-B',
      '-N',
      '-h',
      bridgeConfig.host,
      '-P',
      String(bridgeConfig.port),
      '-u',
      credentials?.user || bridgeConfig.user,
      '-D',
      bridgeConfig.database,
      '-e',
      query,
    ];

    if (!credentials?.user && String(bridgeConfig.password || '') !== '') {
      args.splice(args.indexOf('-D'), 0, `--password=${bridgeConfig.password}`);
    }

    const child = spawn(bridgeConfig.mysqlExePath, args, {
      cwd,
      windowsHide: true,
      ...(credentials?.user ? { env: { ...process.env, MYSQL_PWD: String(credentials.password || '') } } : {}),
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (error) => rejectPromise(error));

    const queryTimeout = setTimeout(() => {
      child.kill();
      rejectPromise(new Error('mysql.exe excedio el tiempo de espera de 30 segundos.'));
    }, 30000);

    child.on('close', (code) => {
      clearTimeout(queryTimeout);
      if (code !== 0) {
        rejectPromise(new Error(stderr || `mysql.exe finalizo con codigo ${code}`));
        return;
      }

      resolvePromise(
        stdout
          .split(/\r?\n/)
          .filter((line) => line.trim() && !line.startsWith('Warning:'))
      );
    });
  });

const sicarQuoteSync = createSicarQuoteSyncManager({
  runMysqlQuery,
  sqlEscape,
  branchId: bridgeConfig.branchId,
});

const sicarClientSync = createSicarClientSyncManager({
  runMysqlQuery,
  repoRoot,
});

const orderArchive = createOrderArchiveManager({
  repoRoot,
});
const storeRewardsSync = createStoreRewardsSyncManager({
  onArchivedOrderUpdated: orderArchive.patchLocalArchivedOrder,
});
const storeWelcomeCouponSync = createStoreWelcomeCouponSyncManager();
const sicarPriceSync = createSicarPriceSyncManager({
  getDatabase: getAuthenticatedFirebaseDatabase,
  ensureSession: ensureAuthenticatedFirebaseSession,
  fetchSicarPrices: (codes) => getSicarPriceRowsByCodes(codes),
  branchId: bridgeConfig.branchId,
});

// Every branch runs its own connector against its own SICAR, with the
// read-only user csm_gold_ro and never root. Live mode also needs the SICAR
// columns confirmed by the diagnostic (goldInvoiceSicar.confirmed).
const startGoldInvoiceConnector = () => {
  const problems = [
    ...goldMysqlCredentialProblems(goldInvoiceConfig.mysql),
    ...(goldInvoiceConfig.mode === 'live' ? liveSchemaProblems(goldInvoiceConfig.sicar) : []),
  ];
  if (problems.length) {
    console.error(`Puntos por factura (Miembro Gold) no inicia en ${bridgeConfig.branchId}: ${problems.join(' ')}`);
    return null;
  }
  // Its Firebase account must have role service and this branch (decision
  // 17). If the integrator's own account has another role, a separate one
  // goes in SICAR_GOLD_FIREBASE_USERNAME / SICAR_GOLD_FIREBASE_PASSWORD.
  const ownSession = process.env.SICAR_GOLD_FIREBASE_USERNAME || process.env.SICAR_GOLD_FIREBASE_EMAIL
    ? createScriptFirebaseSession({
        appName: 'sicar-gold-connector',
        usernameEnv: 'SICAR_GOLD_FIREBASE_USERNAME',
        scopeEnv: 'SICAR_GOLD_FIREBASE_SCOPE',
        passwordEnv: 'SICAR_GOLD_FIREBASE_PASSWORD',
        emailEnv: 'SICAR_GOLD_FIREBASE_EMAIL',
      })
    : null;
  try {
    const connector = createGoldInvoiceConnector({
      config: goldInvoiceConfig,
      source: createGoldSicarSource({
        runQuery: (sql) => runMysqlQuery(sql, { credentials: goldInvoiceConfig.mysql }),
        schema: goldInvoiceConfig.sicar,
      }),
      database: ownSession ? ownSession.database : getAuthenticatedFirebaseDatabase(),
      authenticate: ownSession ? ownSession.signIn : ensureAuthenticatedFirebaseSession,
      getIdToken: ownSession ? ownSession.getIdToken : async () => (await ensureAuthenticatedFirebaseSession()).getIdToken(),
      stateDir: resolve(repoRoot, 'tmp'),
    });
    connector.start().catch((error) => {
      console.error('No se pudo iniciar Puntos por factura (Miembro Gold):', error?.message || error);
      connector.stop();
    });
    return connector;
  } catch (error) {
    console.error('No se pudo iniciar Puntos por factura (Miembro Gold):', error?.message || error);
    return null;
  }
};

const getOverallQuantityTotal = async (startDate, endExclusiveDate) => {
  const rows = await runMysqlQuery(`
    SELECT ROUND(COALESCE(SUM(dv.cantidad), 0), 4)
    FROM detallev dv
    INNER JOIN venta v ON v.ven_id = dv.ven_id
    INNER JOIN articulo a ON a.art_id = dv.art_id
    WHERE v.fecha >= '${sqlEscape(startDate)}'
      AND v.fecha < '${sqlEscape(endExclusiveDate)}'
      AND v.status = 1
      AND a.status = 1
      AND a.servicio = 0;
  `);

  return Number(rows[0] || 0);
};

const getSicarCatalogRows = async (startDate, endExclusiveDate) => {
  const departmentNames = SICAR_SYNC_DEPARTMENTS.map((entry) => `'${sqlEscape(entry.sicarDepartment)}'`).join(', ');
  const rows = await runMysqlQuery(`
    SELECT
      COALESCE(d.nombre, ''),
      COALESCE(c.nombre, ''),
      a.art_id,
      a.clave,
      a.descripcion,
      UPPER(TRIM(COALESCE(MAX(NULLIF(dv.unidad, '')), u.nombre, 'PZA'))),
      ROUND(SUM(dv.cantidad), 4),
      ROUND(SUM(dv.importeCon), 2),
      COUNT(DISTINCT dv.ven_id),
      ROUND(MAX(a.precio1), 6),
      ROUND(MAX(a.precio1) * (1 + COALESCE(MAX(tax.taxRatePct), 0) / 100), 6),
      COALESCE(MAX(tax.taxRatePct), 0),
      COALESCE(img.img_id, 0),
      COALESCE(i.md5, '')
    FROM detallev dv
    INNER JOIN venta v ON v.ven_id = dv.ven_id
    INNER JOIN articulo a ON a.art_id = dv.art_id
    LEFT JOIN categoria c ON c.cat_id = a.cat_id
    LEFT JOIN departamento d ON d.dep_id = c.dep_id
    LEFT JOIN unidad u ON u.uni_id = a.unidadVenta
    LEFT JOIN (
      SELECT
        art_id,
        COALESCE(MAX(CASE WHEN seleccionada = 1 THEN img_id ELSE NULL END), MIN(img_id)) AS img_id
      FROM articuloimagen
      GROUP BY art_id
    ) img ON img.art_id = a.art_id
    LEFT JOIN (
      SELECT
        ai.art_id,
        ROUND(
          SUM(
            CASE
              WHEN COALESCE(imp.status, 1) = 1
                AND COALESCE(imp.tras, 0) = 1
                AND UPPER(COALESCE(imp.tipoFactor, 'Tasa')) = 'TASA'
              THEN COALESCE(imp.impuesto, 0)
              ELSE 0
            END
          ),
          6
        ) AS taxRatePct
      FROM articuloimpuesto ai
      INNER JOIN impuesto imp ON imp.imp_id = ai.imp_id
      GROUP BY ai.art_id
    ) tax ON tax.art_id = a.art_id
    LEFT JOIN imagen i ON i.img_id = img.img_id
    WHERE v.fecha >= '${sqlEscape(startDate)}'
      AND v.fecha < '${sqlEscape(endExclusiveDate)}'
      AND v.status = 1
      AND a.status = 1
      AND a.servicio = 0
      AND d.nombre IN (${departmentNames})
    GROUP BY
      d.nombre,
      c.nombre,
      a.art_id,
      a.clave,
      a.descripcion,
      tax.taxRatePct,
      img.img_id,
      i.md5
    HAVING MAX(a.precio1) > 0
    ORDER BY d.nombre, SUM(dv.cantidad) DESC, a.descripcion ASC;
  `);

  return rows
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length >= 14)
    .map((parts) => ({
      sicarDepartment: parts[0],
      sicarCategory: parts[1],
      artId: Number(parts[2] || 0),
      code: String(parts[3] || '').trim(),
      name: String(parts[4] || '').trim(),
      unit: String(parts[5] || '').trim(),
      quantitySold: Number(parts[6] || 0),
      amountSold: Number(parts[7] || 0),
      tickets: Number(parts[8] || 0),
      basePrice: Number(parts[9] || 0),
      price: Number(parts[10] || 0),
      taxRatePct: Number(parts[11] || 0),
      imageId: Number(parts[12] || 0),
      imageHash: String(parts[13] || '').trim(),
    }))
    .filter((row) => row.code && row.name && row.price > 0 && row.quantitySold > 0);
};

const getSicarPriceRowsByCodes = async (codes = []) => {
  const uniqueCodes = Array.from(new Set(codes.map((code) => String(code || '').trim()).filter(Boolean)));
  if (uniqueCodes.length === 0) {
    return [];
  }

  const rows = [];

  for (const codeChunk of splitIntoChunks(uniqueCodes, 200)) {
    const codeList = codeChunk.map((code) => `'${sqlEscape(code)}'`).join(', ');
    const chunkRows = await runMysqlQuery(`
      SELECT
        a.art_id,
        a.clave,
        a.descripcion,
        COALESCE(d.nombre, ''),
        COALESCE(c.nombre, ''),
        UPPER(TRIM(COALESCE(u.nombre, 'PZA'))),
        ROUND(a.precio1, 6),
        ROUND(a.precio1 * (1 + COALESCE(tax.taxRatePct, 0) / 100), 6),
        COALESCE(tax.taxRatePct, 0)
      FROM articulo a
      LEFT JOIN categoria c ON c.cat_id = a.cat_id
      LEFT JOIN departamento d ON d.dep_id = c.dep_id
      LEFT JOIN unidad u ON u.uni_id = a.unidadVenta
      LEFT JOIN (
        SELECT
          ai.art_id,
          ROUND(
            SUM(
              CASE
                WHEN COALESCE(imp.status, 1) = 1
                  AND COALESCE(imp.tras, 0) = 1
                  AND UPPER(COALESCE(imp.tipoFactor, 'Tasa')) = 'TASA'
                THEN COALESCE(imp.impuesto, 0)
                ELSE 0
              END
            ),
            6
          ) AS taxRatePct
        FROM articuloimpuesto ai
        INNER JOIN impuesto imp ON imp.imp_id = ai.imp_id
        GROUP BY ai.art_id
      ) tax ON tax.art_id = a.art_id
      WHERE a.status = 1
        AND a.servicio = 0
        AND a.precio1 > 0
        AND a.clave IN (${codeList})
      ORDER BY a.clave ASC;
    `);

    chunkRows
      .map((line) => line.split('\t'))
      .filter((parts) => parts.length >= 9)
      .forEach((parts) => {
        rows.push({
          artId: Number(parts[0] || 0),
          code: String(parts[1] || '').trim(),
          name: String(parts[2] || '').trim(),
          sicarDepartment: String(parts[3] || '').trim(),
          sicarCategory: String(parts[4] || '').trim(),
          unit: String(parts[5] || '').trim(),
          basePrice: Number(parts[6] || 0),
          price: Number(parts[7] || 0),
          taxRatePct: Number(parts[8] || 0),
        });
      });
  }

  return rows.filter((row) => row.code && row.price > 0);
};

const buildCatalogSelection = async () => {
  const { startDate, endExclusiveDate, endInclusiveDate } = getWindowDates();
  const totalOverallQuantity = await getOverallQuantityTotal(startDate, endExclusiveDate);
  const rawRows = await getSicarCatalogRows(startDate, endExclusiveDate);

  const normalizedRows = rawRows
    .map((row) => {
      const resolved = resolveRowDepartment(row);
      if (!resolved) {
        return null;
      }

      const storeSubcategory =
        resolved.override?.storeSubcategory ||
        normalizeStoreSubcategory(
          row.sicarCategory || resolved.override?.sicarCategory,
          resolved.departmentConfig.storeCategoryId
        ) ||
        String(resolved.departmentConfig.storeCategoryLabel || '').trim() ||
        'General';

      return {
        ...row,
        sicarDepartment: resolved.departmentName,
        sicarCategory: resolved.override?.sicarCategory || row.sicarCategory,
        storeCategory: resolved.departmentConfig.storeCategoryId,
        storeCategoryLabel: resolved.departmentConfig.storeCategoryLabel,
        storeSubcategory,
        sortOrder: resolved.departmentConfig.sortOrder,
        hasImage: row.imageId > 0,
      };
    })
    .filter(Boolean);

  const byDepartment = new Map();
  normalizedRows.forEach((row) => {
    if (!byDepartment.has(row.sicarDepartment)) {
      byDepartment.set(row.sicarDepartment, []);
    }
    byDepartment.get(row.sicarDepartment).push(row);
  });

  const summary = [];
  const selectedProducts = [];

  Array.from(byDepartment.entries())
    .sort((left, right) => {
      const leftConfig = getSicarDepartmentConfig(left[0]);
      const rightConfig = getSicarDepartmentConfig(right[0]);
      return Number(leftConfig?.sortOrder || 999) - Number(rightConfig?.sortOrder || 999);
    })
    .forEach(([departmentName, rows]) => {
      const departmentTotal = rows.reduce((sum, row) => sum + Number(row.quantitySold || 0), 0);
      const departmentShare = totalOverallQuantity > 0 ? (departmentTotal / totalOverallQuantity) * 100 : 0;
      if (departmentTotal <= 0 || departmentShare < SICAR_MIN_OVERALL_SHARE_PCT) {
        return;
      }

      const sortedRows = [...rows].sort((left, right) => {
        if (right.quantitySold !== left.quantitySold) {
          return right.quantitySold - left.quantitySold;
        }
        return String(left.name || '').localeCompare(String(right.name || ''));
      });

      let cumulativeQuantity = 0;
      const selectedRows = [];

      sortedRows.forEach((row) => {
        if (selectedRows.length > 0 && cumulativeQuantity / departmentTotal >= SICAR_SYNC_THRESHOLD_PCT / 100) {
          return;
        }

        cumulativeQuantity += Number(row.quantitySold || 0);
        selectedRows.push(row);
      });

      const forcedSubcategories = new Set(
        getForcedSicarSubcategories(rows[0]?.storeCategory).map((subcategory) => String(subcategory || '').trim())
      );

      if (forcedSubcategories.size > 0) {
        const existingCodes = new Set(selectedRows.map((row) => row.code));
        sortedRows.forEach((row) => {
          if (!forcedSubcategories.has(String(row.storeSubcategory || '').trim()) || existingCodes.has(row.code)) {
            return;
          }

          selectedRows.push(row);
          existingCodes.add(row.code);
        });
      }

      let selectedCumulativeQuantity = 0;
      const rankedSelectedRows = selectedRows.map((row) => {
        selectedCumulativeQuantity += Number(row.quantitySold || 0);
        return {
          ...row,
          cumulativeDepartmentPct: Number(((selectedCumulativeQuantity / departmentTotal) * 100).toFixed(2)),
        };
      });

      const subcategories = Array.from(
        new Set(rankedSelectedRows.map((row) => String(row.storeSubcategory || '').trim()).filter(Boolean))
      );

      summary.push({
        sicarDepartment: departmentName,
        storeCategory: rankedSelectedRows[0]?.storeCategory || '',
        storeCategoryLabel: rankedSelectedRows[0]?.storeCategoryLabel || departmentName,
        totalQuantity: Number(departmentTotal.toFixed(4)),
        overallSharePct: Number(departmentShare.toFixed(2)),
        soldSkuCount: sortedRows.length,
        selectedSkuCount: rankedSelectedRows.length,
        subcategories,
      });

      rankedSelectedRows.forEach((row, index) => {
        selectedProducts.push({
          code: row.code,
          name: row.name,
          price: Number(row.price.toFixed(2)),
          unit: normalizeStoreUnit(row.unit),
          category: row.storeCategory,
          categoryLabel: row.storeCategoryLabel,
          subcategory: row.storeSubcategory,
          active: true,
          promo: false,
          description: '',
          sicar: {
            artId: row.artId,
            department: departmentName,
            category: row.sicarCategory,
            basePrice: Number(row.basePrice.toFixed(4)),
            taxRatePct: Number(row.taxRatePct.toFixed(4)),
            quantitySold90d: Number(row.quantitySold.toFixed(4)),
            amountSold90d: Number(row.amountSold.toFixed(2)),
            tickets90d: row.tickets,
            overallDepartmentSharePct: Number(departmentShare.toFixed(2)),
            departmentRank: index + 1,
            cumulativeDepartmentPct: row.cumulativeDepartmentPct,
            imageId: row.imageId,
            imageHash: row.imageHash,
            hasImage: row.hasImage,
          },
        });
      });
    });

  const categories = summary.map((item) => ({
    id: item.storeCategory,
    label: item.storeCategoryLabel,
    subcategories: item.subcategories,
    active: true,
    sortOrder: getSicarDepartmentConfig(item.sicarDepartment)?.sortOrder || 999,
  }));

  return {
    generatedAt: new Date().toISOString(),
    dateWindow: {
      startDate,
      endInclusiveDate,
      endExclusiveDate,
    },
    rules: {
      thresholdPct: SICAR_SYNC_THRESHOLD_PCT,
      minOverallSharePct: SICAR_MIN_OVERALL_SHARE_PCT,
    },
    totalOverallQuantity: Number(totalOverallQuantity.toFixed(4)),
    summary,
    categories,
    products: selectedProducts,
  };
};

const buildRecentSoldCatalogSelection = async (daysBack = 30) => {
  const { startDate, endExclusiveDate, endInclusiveDate, daysBack: resolvedDaysBack } =
    getRecentDaysWindowDates(daysBack);
  const rawRows = await getSicarCatalogRows(startDate, endExclusiveDate);

  const products = rawRows
    .map((row) => {
      const resolved = resolveRowDepartment(row);
      if (!resolved) {
        return null;
      }

      const storeSubcategory =
        resolved.override?.storeSubcategory ||
        normalizeStoreSubcategory(
          row.sicarCategory || resolved.override?.sicarCategory,
          resolved.departmentConfig.storeCategoryId
        ) ||
        'Otros';

      return {
        code: row.code,
        name: row.name,
        price: Number(row.price.toFixed(2)),
        unit: normalizeStoreUnit(row.unit),
        category: resolved.departmentConfig.storeCategoryId,
        categoryLabel: resolved.departmentConfig.storeCategoryLabel,
        subcategory: storeSubcategory,
        active: true,
        promo: false,
        description: '',
        sicar: {
          artId: row.artId,
          department: resolved.departmentName,
          category: resolved.override?.sicarCategory || row.sicarCategory,
          basePrice: Number(row.basePrice.toFixed(4)),
          taxRatePct: Number(row.taxRatePct.toFixed(4)),
          quantitySold30d: Number(row.quantitySold.toFixed(4)),
          amountSold30d: Number(row.amountSold.toFixed(2)),
          tickets30d: row.tickets,
          imageId: row.imageId,
          imageHash: row.imageHash,
          hasImage: row.imageId > 0,
        },
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      const leftQty = Number(left?.sicar?.quantitySold30d || 0);
      const rightQty = Number(right?.sicar?.quantitySold30d || 0);
      if (rightQty !== leftQty) {
        return rightQty - leftQty;
      }

      return String(left?.name || '').localeCompare(String(right?.name || ''), 'es', {
        sensitivity: 'base',
      });
    });

  return {
    generatedAt: new Date().toISOString(),
    dateWindow: {
      startDate,
      endInclusiveDate,
      endExclusiveDate,
    },
    daysBack: resolvedDaysBack,
    products,
  };
};

const getImageForSku = async (code) => {
  const safeCode = sqlEscape(code);
  const rows = await runMysqlQuery(`
    SELECT
      a.clave,
      img.img_id,
      UPPER(HEX(SUBSTRING(i.imagen, 1, 12))),
      HEX(i.imagen)
    FROM articulo a
    INNER JOIN (
      SELECT
        art_id,
        COALESCE(MAX(CASE WHEN seleccionada = 1 THEN img_id ELSE NULL END), MIN(img_id)) AS img_id
      FROM articuloimagen
      GROUP BY art_id
    ) img ON img.art_id = a.art_id
    INNER JOIN imagen i ON i.img_id = img.img_id
    WHERE a.clave = '${safeCode}'
    LIMIT 1;
  `);

  if (!rows.length) {
    return null;
  }

  const parts = rows[0].split('\t');
  if (parts.length < 4) {
    return null;
  }

  const imageHex = String(parts[3] || '').trim();
  if (!imageHex) {
    return null;
  }

  const mimeType = getMimeTypeFromHex(parts[2]);
  const base64 = Buffer.from(imageHex, 'hex').toString('base64');

  return {
    code: String(parts[0] || '').trim(),
    imageId: Number(parts[1] || 0),
    mimeType,
    dataUrl: `data:${mimeType};base64,${base64}`,
  };
};

const isVersionedApiPath = (pathname = '') => String(pathname || '').startsWith('/api/v1/sicar/');
const readApiKey = (request) => {
  const directKey = String(request?.headers?.['x-sanmartin-api-key'] || '').trim();
  if (directKey) return directKey;
  const authorization = String(request?.headers?.authorization || '').trim();
  return authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
};
const hasApiAccess = (request, pathname) => {
  if (!isVersionedApiPath(pathname)) return true;
  if (!bridgeConfig.apiKey) return isLocalBridgeHostname(bridgeConfig.bindHost);
  return readApiKey(request) === bridgeConfig.apiKey;
};
const routeMatches = (pathname, ...routes) => routes.includes(pathname);
const withBranch = (payload = {}) => ({
  ...payload,
  branchId: bridgeConfig.branchId,
});

const routeRequest = async (request, requestUrl, requestBody = null) => {
  if (!hasApiAccess(request, requestUrl.pathname)) {
    return json(401, { ok: false, error: 'Credencial de integracion invalida.' });
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/health', '/api/v1/sicar/health')) {
    return json(200, {
      ok: true,
      apiVersion: 'v1',
      branchId: bridgeConfig.branchId,
      bridgePort: bridgeConfig.bridgePort,
      bindHost: bridgeConfig.bindHost,
      apiKeyConfigured: Boolean(bridgeConfig.apiKey),
      configPath: localConfigPath || 'env-only',
      cwd,
      repoRoot,
      mysqlExePath: bridgeConfig.mysqlExePath,
      database: bridgeConfig.database,
      host: bridgeConfig.host,
      departments: SICAR_SYNC_DEPARTMENTS.map((entry) => entry.sicarDepartment),
      quoteSyncEnabled: ENABLE_SICAR_QUOTE_SYNC,
      backgroundSyncEnabled: bridgeConfig.enableBackgroundSync,
      quoteSync: sicarQuoteSync.state,
      clientSync: sicarClientSync.state,
      rewardsSync: storeRewardsSync.state,
      welcomeCouponSync: storeWelcomeCouponSync.state,
      orderArchive: orderArchive.state,
    });
  }

  if (requestUrl.pathname === '/api/orders/history') {
    const dateFrom = String(requestUrl.searchParams.get('dateFrom') || '').trim();
    const dateTo = String(requestUrl.searchParams.get('dateTo') || '').trim();

    if (!dateFrom || !dateTo) {
      return json(400, {
        ok: false,
        error: 'Debes enviar dateFrom y dateTo en formato YYYY-MM-DD.',
      });
    }

    const orders = await orderArchive.fetchHistoryByDateRange(dateFrom, dateTo);
    return json(200, {
      ok: true,
      dateFrom,
      dateTo,
      count: orders.length,
      orders,
    });
  }

  if (requestUrl.pathname === '/api/store/rewards/reconcile-history') {
    const payload = await storeRewardsSync.reconcileArchivedRewards();
    return json(200, payload);
  }

  if (requestUrl.pathname === '/api/crm/dashboard') {
    const payload = await getCrmDashboardSnapshot({
      force:
        String(requestUrl.searchParams.get('force') || '')
          .trim()
          .toLowerCase() === 'true',
    });

    return json(200, payload);
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/catalog', '/api/v1/sicar/catalog')) {
    const payload = await buildCatalogSelection();
    return json(200, withBranch(payload));
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/catalog-recent', '/api/v1/sicar/catalog/recent')) {
    const days = Number(requestUrl.searchParams.get('days') || 30);
    const payload = await buildRecentSoldCatalogSelection(days);
    return json(200, withBranch(payload));
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/image', '/api/v1/sicar/image')) {
    const code = String(requestUrl.searchParams.get('code') || '').trim();
    if (!code) {
      return json(400, { ok: false, error: 'Falta el codigo del SKU.' });
    }

    const image = await getImageForSku(code);
    if (!image) {
      return json(404, { ok: false, error: 'No se encontro imagen para ese SKU.' });
    }

    return json(200, withBranch(image));
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/prices', '/api/v1/sicar/prices')) {
    if (String(request.method || '').toUpperCase() !== 'POST') {
      return json(405, { ok: false, error: 'Metodo no permitido.' });
    }

    const requestedCodes = Array.isArray(requestBody?.codes) ? requestBody.codes : [];
    const products = await getSicarPriceRowsByCodes(requestedCodes);

    return json(200, withBranch({
      ok: true,
      requestedCodes: Array.from(new Set(requestedCodes.map((code) => String(code || '').trim()).filter(Boolean))).length,
      matchedCodes: products.length,
      products: products.map((row) => ({
        code: row.code,
        name: row.name,
        price: Number(row.price.toFixed(2)),
        unit: normalizeStoreUnit(row.unit),
        sicar: {
          artId: row.artId,
          department: row.sicarDepartment,
          category: row.sicarCategory,
          basePrice: Number(row.basePrice.toFixed(4)),
          taxRatePct: Number(row.taxRatePct.toFixed(4)),
        },
      })),
    }));
  }

  if (routeMatches(requestUrl.pathname, '/api/sicar/quote', '/api/v1/sicar/quote')) {
    if (String(request.method || '').toUpperCase() !== 'POST') {
      return json(405, { ok: false, error: 'Metodo no permitido.' });
    }

    if (!ENABLE_SICAR_QUOTE_SYNC) {
      return json(503, {
        ok: false,
        error: 'La creacion de cotizaciones SICAR esta desactivada temporalmente mientras revisamos la estructura correcta.',
      });
    }

    const orderKey = String(requestBody?.orderKey || '').trim();
    if (!orderKey) {
      return json(400, { ok: false, error: 'Falta el orderKey del pedido.' });
    }

    const applyToFirebase =
      requestBody?.applyToFirebase === true ||
      String(requestBody?.applyToFirebase || '').trim().toLowerCase() === 'true';

    const payload = await sicarQuoteSync.syncOrderQuote(orderKey, {
      applyToFirebase,
    });

    return json(200, withBranch({
      ok: true,
      orderKey: payload.orderKey,
      applyToFirebase,
      createdQuote: payload.createdQuote,
      missingCodes: payload.missingCodes,
      customerPhone: payload.customerPhone,
      customerName: payload.customerName,
      whatsappMessage: payload.whatsappMessage,
      quote: payload.quote,
    }));
  }

  return text(404, 'SICAR bridge activo');
};

const readJsonBody = (request) =>
  new Promise((resolvePromise, rejectPromise) => {
    let rawBody = '';

    request.on('data', (chunk) => {
      rawBody += chunk.toString('utf8');
      if (rawBody.length > 1024 * 1024 * 2) {
        rejectPromise(new Error('El cuerpo de la solicitud es demasiado grande.'));
        request.destroy();
      }
    });

    request.on('end', () => {
      const cleanBody = rawBody.trim();
      if (!cleanBody) {
        resolvePromise({});
        return;
      }

      try {
        resolvePromise(JSON.parse(cleanBody));
      } catch (error) {
        rejectPromise(new Error('El cuerpo JSON de la solicitud no es valido.'));
      }
    });

    request.on('error', (error) => rejectPromise(error));
  });

const server = createServer(async (request, response) => {
  if (!request.url) {
    writeResponse(request, response, json(400, { ok: false, error: 'Solicitud invalida.' }));
    return;
  }

  if (request.method === 'OPTIONS') {
    writeResponse(request, response, json(204, {}));
    return;
  }

  if (!['GET', 'POST'].includes(String(request.method || '').toUpperCase())) {
    writeResponse(request, response, json(405, { ok: false, error: 'Metodo no permitido.' }));
    return;
  }

  try {
    const requestUrl = new URL(request.url, `http://127.0.0.1:${bridgeConfig.bridgePort}`);
    const requestBody = request.method === 'POST' ? await readJsonBody(request) : null;
    const result = await routeRequest(request, requestUrl, requestBody);
    writeResponse(request, response, result);
  } catch (error) {
    writeResponse(
      request,
      response,
      json(500, {
        ok: false,
        error: error?.message || 'Fallo interno en SICAR bridge.',
      })
    );
  }
});

server.listen(bridgeConfig.bridgePort, bridgeConfig.bindHost, () => {
  console.log(
    `SICAR bridge ${bridgeConfig.branchId} escuchando en http://${bridgeConfig.bindHost}:${bridgeConfig.bridgePort}`
  );
  if (!bridgeConfig.enableBackgroundSync) {
    console.log(`Sincronizaciones de fondo desactivadas para ${bridgeConfig.branchId}.`);
    return;
  }
  if (IS_PRIMARY_GLOBAL_SYNC_BRANCH) {
    if (bridgeConfig.enableClientSync) {
      sicarClientSync.initAutoSync();
    } else {
      console.log(`Sincronizacion general de clientes desactivada para ${bridgeConfig.branchId}.`);
    }
    storeRewardsSync.initAutoSync()
      .catch((error) => {
        console.error('No se pudo iniciar la sincronizacion de recompensas:', error);
      })
      .finally(() => {
        orderArchive.initAutoArchive();
      });
    storeWelcomeCouponSync.initAutoSync().catch((error) => {
      console.error('No se pudo iniciar la sincronizacion del cupon de bienvenida:', error);
    });
    if (bridgeConfig.enablePriceSync) {
      sicarPriceSync.initAutoSync().catch((error) => {
        console.error('No se pudieron iniciar los precios SICAR automaticos:', error);
      });
    } else {
      console.log('Precios SICAR automaticos desactivados (enablePriceSync).');
    }
  } else {
    console.log(
      `Procesos globales de clientes, recompensas, cupones y archivo reservados para granada; ${bridgeConfig.branchId} ejecuta solo cotizaciones SICAR.`
    );
  }
  if (ENABLE_SICAR_QUOTE_SYNC) {
    sicarQuoteSync.initAutoSync();
  } else {
    console.log('Cotizaciones SICAR desactivadas temporalmente.');
  }
  if (goldInvoiceConfig.enabled) {
    startGoldInvoiceConnector();
  }
});
