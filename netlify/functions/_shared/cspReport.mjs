// Reports from the web's Content Security Policy (scripts/lib/contentSecurityPolicy.mjs).
// Each report says what the policy would have blocked on one of our pages. We
// keep only what helps fix the policy, and only in the function log:
//   - the page: its origin and first path segment (/tienda, /admintv...);
//   - the directive (script-src-elem, connect-src...);
//   - what was blocked: its origin, or a keyword such as "inline";
//   - our file and line that tried, when it is one of our /assets files;
//   - the browser family, and whether it is a phone.
// Never full addresses (they can carry order keys or the bank's SpiToken),
// never code samples, never the policy text, the IP or the full user agent.
// Nothing is written to the database. Browser extensions and pages that are not
// ours are counted and dropped.

export const MAX_BODY_BYTES = 32 * 1024;
export const MAX_REPORTS_PER_REQUEST = 20;
export const DEDUPE_MS = 10 * 60 * 1000;
const MAX_SEEN = 500;

const OUR_HOSTS = [/(^|\.)sanmartinsr\.com$/, /^tiendavirtual-2ced1\.(web\.app|firebaseapp\.com)$/, /^verdant-youtiao-5cd9d3\.netlify\.app$/];
const KEYWORDS = new Set(['inline', 'eval', 'wasm-eval', 'self', 'data', 'blob', 'trusted-types-policy', 'trusted-types-sink']);
const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension:/i;
const LOCAL_SCHEMES = new Set(['data', 'blob', 'filesystem', 'javascript', 'about']);
// A document of ours with no address of its own: the card iframe (srcdoc) or a
// blank frame. Browsers report it as "about" (the standard strips non-web
// addresses to their scheme) or "about:srcdoc".
const EMBEDDED = 'about:';
const isEmbedded = (lower) => lower === 'about' || lower.startsWith('about:');

const isOurOrigin = (origin) => {
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && OUR_HOSTS.some((pattern) => pattern.test(url.hostname));
  } catch {
    return false;
  }
};

// An address, reduced to what cannot identify a person or a payment.
export const reduceUrl = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (KEYWORDS.has(lower)) return lower;
  if (isEmbedded(lower)) return EMBEDDED;
  if (EXTENSION.test(lower)) return 'extension';
  if (LOCAL_SCHEMES.has(lower)) return `${lower}:`;
  const scheme = lower.match(/^([a-z][a-z0-9+.-]*):/)?.[1];
  if (scheme && LOCAL_SCHEMES.has(scheme)) return `${scheme}:`;
  try {
    const url = new URL(text);
    return ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) ? url.origin : `${url.protocol}`;
  } catch {
    return 'other';
  }
};

// The page: origin plus the first path segment, when it is a plain word.
export const reducePage = (value) => {
  const text = String(value ?? '').trim();
  if (isEmbedded(text.toLowerCase())) return EMBEDDED;
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    const first = url.pathname.split('/')[1] || '';
    return `${url.origin}/${/^[a-z][a-z0-9-]{0,29}$/i.test(first) ? first : ''}`;
  } catch {
    return '';
  }
};

// Our own code keeps its file name (hashed build files: no personal data).
const reduceSource = (value) => {
  const text = String(value ?? '').trim();
  try {
    const url = new URL(text);
    if (isOurOrigin(url.origin) && /^\/assets\/[\w.-]+\.js$/.test(url.pathname)) return `${url.origin}${url.pathname}`;
  } catch { /* falls through */ }
  return reduceUrl(text);
};

const reduceDirective = (value) => {
  const name = String(value ?? '').trim().split(/\s+/)[0].toLowerCase();
  return /^[a-z-]{1,40}$/.test(name) ? name : '';
};

const position = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number < 10_000_000 ? number : undefined;
};

export const browserFamily = (userAgent = '') => {
  const ua = String(userAgent);
  const name = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /SamsungBrowser\//.test(ua) ? 'Samsung'
      : /OPR\/|Opera/.test(ua) ? 'Opera'
        : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
          : /CriOS\/|Chrome\//.test(ua) ? 'Chrome'
            : /Safari\//.test(ua) ? 'Safari'
              : 'other';
  return /Mobile|Android|iPhone|iPad/.test(ua) ? `${name} mobile` : name;
};

// Both formats: report-uri (application/csp-report) and the Reporting API
// (application/reports+json), in case report-to is added later.
const rawReports = (payload) => {
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload['csp-report']) {
    const report = payload['csp-report'];
    return [{
      page: report['document-uri'],
      directive: report['effective-directive'] || report['violated-directive'],
      blocked: report['blocked-uri'],
      source: report['source-file'],
      line: report['line-number'],
      column: report['column-number'],
      disposition: report.disposition,
    }];
  }
  if (Array.isArray(payload)) {
    return payload.filter((entry) => entry?.type === 'csp-violation' && entry.body).map(({ body }) => ({
      page: body.documentURL,
      directive: body.effectiveDirective,
      blocked: body.blockedURL,
      source: body.sourceFile,
      line: body.lineNumber,
      column: body.columnNumber,
      disposition: body.disposition,
    }));
  }
  return [];
};

export const summarizeReport = (raw, userAgent) => {
  const entry = {
    page: reducePage(raw.page),
    directive: reduceDirective(raw.directive),
    blocked: reduceUrl(raw.blocked),
    disposition: raw.disposition === 'enforce' ? 'enforce' : 'report',
    browser: browserFamily(userAgent),
  };
  const source = reduceSource(raw.source);
  if (source) entry.source = source;
  const line = position(raw.line);
  const column = position(raw.column);
  if (line !== undefined) entry.line = line;
  if (column !== undefined) entry.column = column;
  return entry;
};

const isOurPage = (page) => page === EMBEDDED || isOurOrigin(page.replace(/\/[^/]*$/, ''));

// Reads one request's body and logs each new report once per DEDUPE_MS
// (per warm function instance). Returns what it logged, for tests.
export const createCspReportRecorder = ({ log = (line) => console.warn(line), now = () => Date.now() } = {}) => {
  const seen = new Map();
  return ({ body = '', isBase64Encoded = false, contentType = '', userAgent = '' } = {}) => {
    const result = { logged: [], ignored: 0, repeated: 0 };
    const type = String(contentType).split(';')[0].trim().toLowerCase();
    if (!['application/csp-report', 'application/reports+json', 'application/json'].includes(type)) {
      result.reason = 'type';
      return result;
    }
    let text = String(body || '');
    if (isBase64Encoded) text = Buffer.from(text, 'base64').toString('utf8');
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
      result.reason = 'size';
      return result;
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      result.reason = 'json';
      return result;
    }
    for (const raw of rawReports(payload).slice(0, MAX_REPORTS_PER_REQUEST)) {
      const entry = summarizeReport(raw, userAgent);
      if (!entry.directive || !isOurPage(entry.page) || entry.blocked === 'extension' || entry.source === 'extension') {
        result.ignored += 1;
        continue;
      }
      const key = JSON.stringify(entry);
      const last = seen.get(key);
      const at = now();
      if (last && at - last.at < DEDUPE_MS) {
        last.repeats += 1;
        result.repeated += 1;
        continue;
      }
      if (seen.size >= MAX_SEEN) seen.clear();
      const repeats = last?.repeats || 0;
      seen.set(key, { at, repeats: 0 });
      const line = { ...entry, ...(repeats ? { repeatsSinceLast: repeats } : {}) };
      log(`csp-report ${JSON.stringify(line)}`);
      result.logged.push(line);
    }
    return result;
  };
};
