// Diagnóstico de SOLO LECTURA de SICAR para Miembro Gold (puntos por factura con QR).
//
// Usa la misma conexión que el integrador SICAR de la sucursal: `sicar.local.json`
// (o las variables SICAR_MYSQL_*), y el mismo mysql.exe. No necesita contraseñas nuevas.
//
// Qué hace:
// - Solo ejecuta consultas SHOW y SELECT, una por vez, dentro de una transacción de
//   solo lectura que siempre termina en ROLLBACK. No crea, cambia ni borra nada.
// - Averigua la estructura real de las ventas: caja, folio, estados, anulaciones,
//   devoluciones, vínculo con cotizaciones y ritmo de ventas por hora.
// - No copia nombres, teléfonos, correos, direcciones ni documentos de clientes. Las
//   columnas con esos datos se omiten de los ejemplos.
//
// Uso, en PowerShell, dentro de la carpeta del integrador:
//   node scripts\sicarGoldDiagnostico.mjs              (genera el informe)
//   node scripts\sicarGoldDiagnostico.mjs --mostrar    (solo muestra las consultas fijas, no se conecta)
//   node scripts\sicarGoldDiagnostico.mjs --config C:\ruta\sicar.local.json
//
// El informe queda en Documentos\diagnostico-sicar-gold\. Revisalo antes de enviarlo.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const SHOW_ONLY = args.includes('--mostrar');

// ---------- Configuración: igual que scripts/sicarBridgeServer.mjs ----------
const scriptDir = dirname(fileURLToPath(import.meta.url));
const configCandidates = [
  argValue('--config'),
  resolve(scriptDir, '..', 'sicar.local.json'),
  resolve(process.cwd(), 'sicar.local.json'),
].filter(Boolean);
const configPath = configCandidates.find((candidate) => existsSync(candidate)) || '';
const localConfig = configPath ? JSON.parse(readFileSync(configPath, 'utf8')) : {};

export const config = {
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
};

// ---------- Seguridad ----------
// Columnas que pueden traer datos personales o texto libre: nunca se copian a los ejemplos.
export const PERSONAL_COLUMN = /nom|razon|motiv|causa|texto|mensaje|concepto|leyenda|detalle_?txt|apell|tel|cel|movil|mail|correo|direc|domic|calle|colon|ciudad|estado_?civ|cp$|postal|rfc|curp|nit|ruc|ced|dni|pasap|nota|coment|observ|descrip|contact|whats|clave|pass|pwd|token|firma|foto|imagen|uuid|sello|cadena|xml|cert/i;

const FORBIDDEN = /\b(insert|update|delete|replace|create|alter|drop|truncate|rename|grant|revoke|set|lock|unlock|call|do|handler|load|install|uninstall|kill|flush|reset|purge|change|start|stop|commit|rollback|savepoint|release|prepare|execute|deallocate)\b|into\s+(out|dump)file|for\s+update|lock\s+in\s+share|sleep\s*\(|benchmark\s*\(|get_lock\s*\(/i;

const SHOW_ALLOWED = /^show\s+(create\s+table|index\s+from|triggers|events|tables)\b/i;

export const assertReadOnly = (sql) => {
  const text = String(sql || '').trim();
  if (!/^(select|show)\b/i.test(text)) throw new Error(`Consulta rechazada (no es SELECT/SHOW): ${text.slice(0, 80)}`);
  if (text.includes(';')) throw new Error(`Consulta rechazada (más de una sentencia): ${text.slice(0, 80)}`);
  // Quita literales de texto y nombres entre comillas antes de buscar palabras prohibidas.
  const bare = text.replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/`[^`]*`/g, '``');
  let rest;
  if (/^show\b/i.test(bare)) {
    if (!SHOW_ALLOWED.test(bare)) throw new Error(`Consulta rechazada (SHOW no permitido): ${text.slice(0, 80)}`);
    rest = bare.replace(SHOW_ALLOWED, '');
  } else {
    rest = bare.replace(/^select\b/i, '');
  }
  if (FORBIDDEN.test(rest)) throw new Error(`Consulta rechazada (palabra no permitida): ${text.slice(0, 80)}`);
  return text;
};

const IDENT = /^[A-Za-z0-9_$]+$/;

// En los ejemplos solo entran números, fechas y códigos cortos: el texto libre puede
// traer nombres o teléfonos aunque la columna no lo diga.
const SAFE_TYPES = /^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|bit|bool|boolean|date|datetime|timestamp|time|year)$/i;
export const isSafeSampleColumn = ({ name, type, length }) =>
  IDENT.test(String(name || '')) &&
  !PERSONAL_COLUMN.test(String(name || '')) &&
  (SAFE_TYPES.test(String(type || '')) || (/^(char|varchar|enum)$/i.test(String(type || '')) && Number(length || 0) <= 20));
const columnsQuery = (table) =>
  `SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' ORDER BY ORDINAL_POSITION`;
const toColumnInfo = (rows = []) =>
  rows.map((row) => ({ name: row.COLUMN_NAME, type: row.DATA_TYPE, length: row.CHARACTER_MAXIMUM_LENGTH }));
export const ident = (name) => {
  if (!IDENT.test(String(name || ''))) throw new Error(`Nombre de tabla o columna no válido: ${name}`);
  return `\`${name}\``;
};

// mysql -B escapa tabulaciones, saltos de línea y barras.
export const unescapeBatch = (value) =>
  value === 'NULL'
    ? null
    : value.replace(/\\(.)/g, (_, char) => ({ n: '\n', t: '\t', 0: '\0', '\\': '\\' }[char] ?? char));

export const parseBatch = (stdout) => {
  const lines = stdout.split(/\r?\n/).filter((line) => line.length && !line.startsWith('Warning:'));
  if (!lines.length) return { columns: [], rows: [] };
  const columns = lines[0].split('\t');
  const rows = lines.slice(1).map((line) => {
    const cells = line.split('\t').map(unescapeBatch);
    return Object.fromEntries(columns.map((column, index) => [column, cells[index] ?? null]));
  });
  return { columns, rows };
};

// ---------- Ejecución ----------
let readOnlyTransactions = true;
const runQuery = async (sql) => {
  try {
    return await runMysql(sql, readOnlyTransactions);
  } catch (error) {
    // MySQL anteriores a 5.6.5 no aceptan transacciones READ ONLY: se sigue solo con SELECT/SHOW.
    if (readOnlyTransactions && /READ ONLY|near 'ONLY|syntax/i.test(String(error.message))) {
      readOnlyTransactions = false;
      return runMysql(sql, false);
    }
    throw error;
  }
};

const runMysql = (sql, useTransaction) =>
  new Promise((resolvePromise, rejectPromise) => {
    const safeSql = assertReadOnly(sql);
    if (!existsSync(config.mysqlExePath)) {
      rejectPromise(new Error(`No se encontró mysql.exe en ${config.mysqlExePath}`));
      return;
    }
    const wrapped = useTransaction
      ? `SET SESSION TRANSACTION READ ONLY; START TRANSACTION READ ONLY; ${safeSql}; ROLLBACK;`
      : safeSql;
    const child = spawn(
      config.mysqlExePath,
      ['-B', '--default-character-set=utf8', '--connect-timeout=10', '-h', config.host, '-P', String(config.port), '-u', config.user, '-D', config.database, '-e', wrapped],
      // La contraseña va por variable de entorno, no en la línea de comandos.
      { windowsHide: true, env: { ...process.env, MYSQL_PWD: String(config.password || '') } }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', rejectPromise);
    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error('La consulta tardó más de 60 segundos y se canceló.'));
    }, 60000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const cleanError = stderr.split(/\r?\n/).filter((line) => line.trim() && !/^Warning:/i.test(line)).join(' ');
      if (code !== 0) {
        rejectPromise(new Error(cleanError || `mysql.exe terminó con código ${code}`));
        return;
      }
      resolvePromise(parseBatch(stdout));
    });
  });

// ---------- Informe ----------
const sections = [];
const MAX_ROWS = 60;
const MAX_CELL = 4000;

const mdCell = (value) =>
  value === null ? '∅' : String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 200);

const addSection = (id, title, sql, result, note = '') => {
  sections.push({ id, title, sql, note, ...result });
};

const step = async (id, title, sql, note = '') => {
  try {
    const result = await runQuery(sql);
    addSection(id, title, sql, { columns: result.columns, rows: result.rows.slice(0, MAX_ROWS), total: result.rows.length }, note);
    return result.rows;
  } catch (error) {
    addSection(id, title, sql, { error: String(error.message || error).slice(0, 400) }, note);
    return null;
  }
};

const renderMarkdown = () => {
  const out = [];
  out.push(`# Diagnóstico SICAR para Miembro Gold: ${config.branchId}`);
  out.push('');
  out.push(`- Generado: ${new Date().toISOString()}`);
  out.push(`- Base: \`${config.database}\` en ${config.host}:${config.port} (usuario ${config.user})`);
  out.push(`- Configuración: ${configPath || 'variables de entorno'}`);
  out.push(readOnlyTransactions
    ? '- Solo lectura: cada consulta corrió en una transacción READ ONLY terminada en ROLLBACK.'
    : '- Solo lectura: este MySQL no acepta transacciones READ ONLY; se ejecutaron únicamente consultas SELECT y SHOW.');
  out.push('- Sin datos personales: los ejemplos solo copian números, fechas y códigos cortos; nunca nombres, teléfonos, correos, direcciones, documentos ni texto libre.');
  out.push('');
  for (const section of sections) {
    out.push(`## ${section.id}. ${section.title}`);
    if (section.note) out.push('', section.note);
    out.push('', '```sql', section.sql, '```', '');
    if (section.error) {
      out.push(`**Error:** ${section.error}`, '');
      continue;
    }
    if (!section.rows.length) {
      out.push('_Sin filas._', '');
      continue;
    }
    const isCreate = section.columns.some((column) => /^create (table|view)$/i.test(column));
    if (isCreate) {
      for (const row of section.rows) {
        const key = section.columns.find((column) => /^create (table|view)$/i.test(column));
        out.push('```sql', String(row[key] || '').slice(0, MAX_CELL), '```', '');
      }
      continue;
    }
    out.push(`| ${section.columns.join(' | ')} |`);
    out.push(`| ${section.columns.map(() => '---').join(' | ')} |`);
    for (const row of section.rows) out.push(`| ${section.columns.map((column) => mdCell(row[column])).join(' | ')} |`);
    if (section.total > section.rows.length) out.push('', `_Se muestran ${section.rows.length} de ${section.total} filas._`);
    out.push('');
  }
  return out.join('\n');
};

// ---------- Consultas fijas ----------
const DAYS_STATUS = 60;
const FIXED = [
  ['A1', 'Versión, registro binario y zona horaria', 'SELECT @@version AS version, @@log_bin AS log_bin, @@binlog_format AS binlog_format, @@time_zone AS time_zone, @@system_time_zone AS system_time_zone, NOW() AS ahora'],
  ['A2', 'Tablas de la base (nombre, motor y filas aproximadas)', 'SELECT TABLE_NAME, ENGINE, TABLE_ROWS FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME'],
  ['A3', 'Columnas que hablan de caja, folio, serie, cancelación, devolución, cotización o estado', "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND (COLUMN_NAME LIKE '%caj%' OR COLUMN_NAME LIKE '%folio%' OR COLUMN_NAME LIKE '%serie%' OR COLUMN_NAME LIKE '%cancel%' OR COLUMN_NAME LIKE '%anul%' OR COLUMN_NAME LIKE '%devol%' OR COLUMN_NAME LIKE '%cot%' OR COLUMN_NAME LIKE '%status%' OR COLUMN_NAME LIKE '%estado%' OR COLUMN_NAME LIKE '%ticket%' OR COLUMN_NAME LIKE '%turno%' OR COLUMN_NAME LIKE '%corte%') ORDER BY TABLE_NAME, ORDINAL_POSITION"],
  ['A4', 'Estructura de la tabla de ventas', 'SHOW CREATE TABLE `venta`'],
  ['A5', 'Índices de la tabla de ventas', 'SHOW INDEX FROM `venta`'],
  ['A6', 'Estructura del detalle de venta', 'SHOW CREATE TABLE `detallev`'],
  ['A7', 'Estructura de cotizaciones', 'SHOW CREATE TABLE `cotizacion`'],
  ['A8', `Ventas por estado (últimos ${DAYS_STATUS} días)`, `SELECT status, COUNT(*) AS ventas, MIN(fecha) AS primera, MAX(fecha) AS ultima FROM venta WHERE fecha >= CURDATE() - INTERVAL ${DAYS_STATUS} DAY GROUP BY status ORDER BY status`],
  ['A9', 'Ventas por hora en la última semana (horas más movidas)', "SELECT DATE_FORMAT(fecha, '%Y-%m-%d %H:00') AS hora, COUNT(*) AS ventas FROM venta WHERE fecha >= CURDATE() - INTERVAL 7 DAY GROUP BY 1 ORDER BY 2 DESC LIMIT 15"],
  ['A10', '¿ven_id sube con el tiempo? (últimas 10 ventas, solo número, fecha y estado)', 'SELECT ven_id, fecha, status FROM venta ORDER BY ven_id DESC LIMIT 10'],
  ['A11', 'Triggers de la base', 'SHOW TRIGGERS'],
  ['A12', 'Eventos programados de la base', 'SHOW EVENTS'],
  ['A13', 'Clientes con código de tienda virtual (TV-) en esta sucursal', "SELECT COUNT(*) AS clientes_tv FROM cliente WHERE clave LIKE 'TV-%'"],
];

const CANDIDATE_TABLE = /caj|cort|turno|devol|nota|abon|fact|cancel|anul|ticket|folio|credito/i;
const MAX_CANDIDATES = 15;

async function main() {
  if (SHOW_ONLY) {
    console.log('Consultas fijas (además, el script arma consultas de solo lectura según las columnas que encuentre):\n');
    for (const [id, title, sql] of FIXED) console.log(`${id}. ${title}\n   ${assertReadOnly(sql)}\n`);
    return;
  }
  if (!configPath && !process.env.SICAR_MYSQL_PASSWORD) {
    console.warn('Aviso: no encontré sicar.local.json; uso las variables SICAR_MYSQL_* o los valores por defecto.');
  }
  console.log(`Diagnóstico de solo lectura de SICAR (${config.branchId}). Puede tardar un minuto…`);

  const results = {};
  for (const [id, title, sql] of FIXED) {
    results[id] = await step(id, title, sql);
    process.stdout.write('.');
  }

  // Columnas reales de venta, para armar las consultas siguientes sin inventar nombres.
  const ventaInfo = toColumnInfo((await runQuery(columnsQuery('venta')).catch(() => null))?.rows);
  const ventaColumns = ventaInfo.map((column) => column.name);
  const safeVentaColumns = ventaInfo.filter(isSafeSampleColumn).map((column) => column.name);

  if (safeVentaColumns.length) {
    const columnList = safeVentaColumns.map(ident).join(', ');
    await step('B1', 'Ejemplo: 3 ventas válidas recientes (sin columnas personales)', `SELECT ${columnList} FROM venta WHERE status = 1 ORDER BY ven_id DESC LIMIT 3`);
    await step('B2', 'Ejemplo: 3 ventas anuladas recientes (sin columnas personales)', `SELECT ${columnList} FROM venta WHERE status = -1 ORDER BY ven_id DESC LIMIT 3`, 'Sirve para ver qué cambia cuando SICAR anula una venta (fecha o usuario de cancelación, etc.).');
    await step('B3', 'Ejemplo: 3 ventas con otros estados (sin columnas personales)', `SELECT ${columnList} FROM venta WHERE status NOT IN (1, -1) ORDER BY ven_id DESC LIMIT 3`);
  }

  const findColumn = (pattern) => ventaColumns.find((column) => pattern.test(column) && IDENT.test(column));
  const cajaColumn = findColumn(/caj/i);
  if (cajaColumn) {
    await step('C1', `Ventas por caja (columna ${cajaColumn}, últimos 7 días)`, `SELECT ${ident(cajaColumn)} AS caja, COUNT(*) AS ventas, MIN(ven_id) AS primer_ven_id, MAX(ven_id) AS ultimo_ven_id FROM venta WHERE fecha >= CURDATE() - INTERVAL 7 DAY GROUP BY 1 ORDER BY 1`);
    await step('C2', 'Hora más movida por caja (últimos 7 días)', `SELECT ${ident(cajaColumn)} AS caja, DATE_FORMAT(fecha, '%Y-%m-%d %H:00') AS hora, COUNT(*) AS ventas FROM venta WHERE fecha >= CURDATE() - INTERVAL 7 DAY GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10`);
  } else {
    addSection('C1', 'Ventas por caja', '-- No hay columna con "caj" en venta', { columns: [], rows: [], total: 0 }, 'La tabla venta no tiene una columna de caja. Revisar A2/A3 por si la caja está en otra tabla (por ejemplo, cortes o turnos).');
  }

  const folioColumn = findColumn(/folio|ticket|numero|num_?doc|serie/i);
  if (folioColumn) {
    await step('D1', `¿Se repite el folio? (columna ${folioColumn}, último año)`, `SELECT ${ident(folioColumn)} AS folio, COUNT(*) AS veces FROM venta WHERE fecha >= CURDATE() - INTERVAL 365 DAY GROUP BY 1 HAVING COUNT(*) > 1 ORDER BY 2 DESC LIMIT 10`, 'Si aparecen filas, el folio solo no identifica una venta y hay que combinarlo con caja, serie o fecha.');
  }

  const tipoColumn = findColumn(/tipo|doc/i);
  if (tipoColumn && tipoColumn !== folioColumn) {
    await step('D2', `Ventas por tipo de documento (columna ${tipoColumn}, últimos ${DAYS_STATUS} días)`, `SELECT ${ident(tipoColumn)} AS tipo, status, COUNT(*) AS ventas FROM venta WHERE fecha >= CURDATE() - INTERVAL ${DAYS_STATUS} DAY GROUP BY 1, 2 ORDER BY 1, 2`);
  }

  const cotColumn = findColumn(/cot/i);
  if (cotColumn) {
    await step('E1', `Ventas que vienen de una cotización (columna ${cotColumn}, últimos 30 días)`, `SELECT COUNT(*) AS ventas, SUM(${ident(cotColumn)} IS NOT NULL AND ${ident(cotColumn)} <> 0) AS con_cotizacion FROM venta WHERE fecha >= CURDATE() - INTERVAL 30 DAY`);
  }
  const cotizacionColumns =
    (await runQuery("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cotizacion' ORDER BY ORDINAL_POSITION").catch(() => null))?.rows.map((row) => row.COLUMN_NAME) || [];
  const cotVentaColumn = cotizacionColumns.find((column) => /ven/i.test(column) && IDENT.test(column));
  if (cotVentaColumn) {
    await step('E2', `Cotizaciones convertidas en venta (columna ${cotVentaColumn}, últimos 30 días)`, `SELECT COUNT(*) AS cotizaciones, SUM(${ident(cotVentaColumn)} IS NOT NULL AND ${ident(cotVentaColumn)} <> 0) AS con_venta FROM cotizacion WHERE fecha >= CURDATE() - INTERVAL 30 DAY`);
  }
  if (!cotColumn && !cotVentaColumn) {
    addSection('E1', 'Vínculo entre cotización y venta', '-- No hay columnas que lo indiquen', { columns: [], rows: [], total: 0 }, 'Ni venta tiene una columna con "cot" ni cotizacion una con "ven". Puede que SICAR no guarde el vínculo.');
  }

  // Público en general: solo se muestra el nombre si parece un cliente genérico.
  const topClients = await runQuery('SELECT cli_id, COUNT(*) AS ventas FROM venta WHERE fecha >= CURDATE() - INTERVAL 30 DAY GROUP BY cli_id ORDER BY 2 DESC LIMIT 3').catch((error) => ({ error }));
  if (topClients?.rows?.length) {
    const ids = topClients.rows.map((row) => Number(row.cli_id)).filter(Number.isFinite);
    const names = ids.length
      ? (await runQuery(`SELECT cli_id, nombre FROM cliente WHERE cli_id IN (${ids.join(',')})`).catch(() => null))?.rows || []
      : [];
    const byId = new Map(names.map((row) => [String(row.cli_id), String(row.nombre || '')]));
    const rows = topClients.rows.map((row) => {
      const name = byId.get(String(row.cli_id)) || '';
      return {
        cli_id: row.cli_id,
        ventas_30_dias: row.ventas,
        nombre: /p[uú]blico|general|mostrador|contado|varios|gen[eé]rico/i.test(name) ? name : '(cliente real, nombre oculto)',
      };
    });
    addSection('F1', 'Clientes más usados en ventas (para encontrar "Público en general")', 'SELECT cli_id, COUNT(*) FROM venta … ; SELECT cli_id, nombre FROM cliente WHERE cli_id IN (…)', { columns: ['cli_id', 'ventas_30_dias', 'nombre'], rows, total: rows.length }, 'El nombre solo aparece si es un cliente genérico.');
  } else {
    addSection('F1', 'Clientes más usados en ventas', 'SELECT cli_id, COUNT(*) FROM venta …', { error: String(topClients?.error?.message || 'Sin resultado') });
  }

  // Tablas de caja, cortes, devoluciones, notas de crédito, abonos o facturas.
  const tables = (results.A2 || []).map((row) => row.TABLE_NAME).filter((name) => IDENT.test(String(name || '')));
  const candidates = tables.filter((name) => CANDIDATE_TABLE.test(name) && !/^(venta|detallev|cotizacion|cliente)$/i.test(name)).slice(0, MAX_CANDIDATES);
  let index = 0;
  for (const table of candidates) {
    index += 1;
    await step(`G${index}`, `Estructura de \`${table}\``, `SHOW CREATE TABLE ${ident(table)}`);
    const info = toColumnInfo((await runQuery(columnsQuery(table)).catch(() => null))?.rows);
    const columns = info.map((column) => column.name);
    const safe = info.filter(isSafeSampleColumn).map((column) => column.name).slice(0, 25);
    if (safe.length) {
      const orderColumn = columns.find((column) => /_id$|^id/i.test(column) && IDENT.test(column)) || safe[0];
      await step(`G${index}b`, `Ejemplo de \`${table}\`: 3 filas recientes (sin columnas personales)`, `SELECT ${safe.map(ident).join(', ')} FROM ${ident(table)} ORDER BY ${ident(orderColumn)} DESC LIMIT 3`);
    }
    process.stdout.write('.');
  }

  const folder = join(homedir(), 'Documents', 'diagnostico-sicar-gold');
  mkdirSync(folder, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const base = join(folder, `diagnostico-${config.branchId}-${stamp}`);
  writeFileSync(`${base}.md`, renderMarkdown(), 'utf8');
  writeFileSync(`${base}.json`, JSON.stringify({ branchId: config.branchId, generatedAt: new Date().toISOString(), sections }, null, 2), 'utf8');
  const failed = sections.filter((section) => section.error).length;
  console.log(`\n\nListo. ${sections.length} consultas, ${failed} con error (es normal si una tabla no existe).`);
  console.log(`Informe: ${base}.md`);
  console.log('Revisalo antes de enviarlo. No contiene contraseñas ni datos personales de clientes.');
}

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const isDirectRun = Boolean(process.argv[1]) && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url));
if (isDirectRun) {
  main().catch((error) => {
    console.error(`\nNo se pudo completar el diagnóstico: ${error.message || error}`);
    process.exitCode = 1;
  });
}
