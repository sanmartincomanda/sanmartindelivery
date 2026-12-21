// The web's Content Security Policy: what netlify.toml and firebase.json send,
// what the policy allows, and what the report receiver keeps. The browser check
// (no reports on the store, Comanda and Delivery Manager) is in
// scripts/testBacTienda.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CSP_DIRECTIVES, CSP_REPORT_PATH, CSP_REPORT_URL, FIREBASE_HOSTING_CSP, NETLIFY_CSP, POWERTRANZ_ORIGINS,
  buildContentSecurityPolicy, parseContentSecurityPolicy,
} from './lib/contentSecurityPolicy.mjs';
import { bacGatewayOrigin } from '../netlify/functions/_shared/bacPayments.mjs';
import { DEDUPE_MS, MAX_BODY_BYTES, browserFamily, createCspReportRecorder } from '../netlify/functions/_shared/cspReport.mjs';
import { handler } from '../netlify/functions/csp-report.mjs';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// netlify.toml [[headers]] blocks: { for, values }.
const netlifyHeaderBlocks = () => read('netlify.toml').split('[[headers]]').slice(1).map((block) => {
  const values = {};
  for (const line of block.split('\n')) {
    const match = line.match(/^\s*([A-Za-z-]+)\s*=\s*(".*")\s*$/);
    if (match) values[match[1]] = JSON.parse(match[2]);
  }
  return { for: values.for, values };
});
const firebaseHeaderBlocks = () => JSON.parse(read('firebase.json')).hosting.headers.map((block) => ({
  for: block.source,
  values: Object.fromEntries(block.headers.map(({ key, value }) => [key, value])),
}));

test('Netlify and Firebase Hosting send the policy, report-only, from one source', () => {
  for (const [name, blocks, all, expected] of [
    ['netlify.toml', netlifyHeaderBlocks(), '/*', NETLIFY_CSP],
    ['firebase.json', firebaseHeaderBlocks(), '**', FIREBASE_HOSTING_CSP],
  ]) {
    const withPolicy = blocks.filter((block) => block.values['Content-Security-Policy-Report-Only']);
    assert.deepEqual(withPolicy.map((block) => block.for), [all], `${name}: one policy, on every page`);
    assert.equal(withPolicy[0].values['Content-Security-Policy-Report-Only'], expected, `${name}: the policy text`);
    // Report-only until plan step 12: an enforced policy today would block the
    // BAC iframe's auto-submit script (see the plan).
    assert.ok(blocks.every((block) => !('Content-Security-Policy' in block.values)), `${name}: nothing enforced yet`);
    // The frame headers stay as they were.
    assert.equal(withPolicy[0].values['X-Frame-Options'], 'DENY');
  }
  assert.ok(NETLIFY_CSP.endsWith(`report-uri ${CSP_REPORT_PATH}`), 'Netlify reports to its own function');
  assert.ok(FIREBASE_HOSTING_CSP.endsWith(`report-uri ${CSP_REPORT_URL}`), 'Firebase Hosting reports to the store');
  assert.ok(fs.existsSync(new URL(`../netlify/functions/${CSP_REPORT_PATH.split('/').pop()}.mjs`, import.meta.url)), 'the receiver exists');
});

test('only our code runs: no inline scripts, eval or open script sources', () => {
  const policy = parseContentSecurityPolicy(NETLIFY_CSP);
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'wasm-unsafe-eval'", '*', 'https:', 'http:', 'data:', 'blob:']) {
    assert.ok(!policy['script-src'].includes(bad), `script-src allows ${bad}`);
    assert.ok(!policy['default-src'].includes(bad), `default-src allows ${bad}`);
  }
  assert.deepEqual(policy['default-src'], ["'self'"]);
  assert.deepEqual(policy['object-src'], ["'none'"]);
  assert.deepEqual(policy['base-uri'], ["'self'"]);
  assert.deepEqual(policy['frame-ancestors'], ["'none'"]);
  for (const [directive, sources] of Object.entries(policy)) {
    if (directive === 'report-uri') continue;
    for (const source of sources) {
      const keyword = /^'[a-z-]+'$/.test(source) || ['data:', 'blob:', 'https:'].includes(source);
      const origin = /^(https|wss):\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(source);
      const bridge = directive === 'connect-src' && source === 'http://127.0.0.1:3077';
      assert.ok(keyword || origin || bridge, `${directive}: unexpected source ${source}`);
      // A wildcard covers one company's subdomains, never a whole public suffix.
      if (source.includes('*.')) assert.ok(/^(https|wss):\/\/\*\.(firebaseio\.com|googleapis\.com)$/.test(source), `${directive}: wide wildcard ${source}`);
    }
  }
  // https: is only for things that cannot run code.
  for (const [directive, sources] of Object.entries(policy)) {
    if (sources.includes('https:')) assert.ok(['img-src', 'media-src'].includes(directive), `${directive} allows any https site`);
  }
});

test('the BAC card frame opens our bridge page, then Powertranz; the store posts only to itself', () => {
  const policy = parseContentSecurityPolicy(NETLIFY_CSP);
  const gateways = ['staging', 'production'].map((env) => bacGatewayOrigin({ BAC_PTZ_ENV: env }));
  assert.deepEqual([...POWERTRANZ_ORIGINS].sort(), [...gateways].sort(), 'the same origins the server uses');
  // bac-hosted-frame lives on the store (and on the lab, 'self').
  for (const source of ["'self'", 'https://tienda.sanmartinsr.com']) {
    assert.ok(policy['frame-src'].includes(source), `frame-src misses ${source}`);
  }
  assert.deepEqual(policy['form-action'], ["'self'", 'https://tienda.sanmartinsr.com'], 'the store posts only to itself');
  for (const origin of gateways) {
    assert.ok(policy['frame-src'].includes(origin), `frame-src misses ${origin}`);
    assert.ok(!policy['script-src'].includes(origin), `script-src allows ${origin}`);
    assert.ok(!policy['connect-src'].includes(origin), `connect-src allows ${origin}: the store never calls Powertranz`);
  }
});

test('the pages have no inline scripts the policy would block', () => {
  const pages = [['index.html', read('index.html')]];
  if (fs.existsSync(new URL('../dist/index.html', import.meta.url))) pages.push(['dist/index.html', read('dist/index.html')]);
  for (const [name, html] of pages) {
    const scripts = html.match(/<script\b[^>]*>/gi) || [];
    assert.ok(scripts.length >= 1, `${name}: no script`);
    for (const tag of scripts) assert.match(tag, /\ssrc=/, `${name}: inline script ${tag}`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${name}: inline event handler`);
  }
});

test('test-only sources are added without touching production text', () => {
  const local = buildContentSecurityPolicy({ extra: { 'connect-src': ['http://127.0.0.1:9000', "'self'"] } });
  assert.equal(parseContentSecurityPolicy(local)['connect-src'].filter((s) => s === "'self'").length, 1);
  assert.ok(local.includes('http://127.0.0.1:9000'));
  assert.ok(!NETLIFY_CSP.includes('9000'));
  assert.deepEqual(Object.keys(parseContentSecurityPolicy(NETLIFY_CSP)), [...Object.keys(CSP_DIRECTIVES), 'report-uri']);
});

// ---------------------------------------------------------------- receiver
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A146M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const SPI_TOKEN = 'qa-spi-token-6c1f9e0b44';
const legacy = (fields) => JSON.stringify({ 'csp-report': {
  'document-uri': 'https://tienda.sanmartinsr.com/tienda/pedido/-OrderKey123?token=abc#pago',
  referrer: 'https://www.google.com/search?q=ana+prueba',
  'violated-directive': 'script-src-elem',
  'effective-directive': 'script-src-elem',
  'original-policy': NETLIFY_CSP,
  disposition: 'report',
  'blocked-uri': `https://evil.example/steal.js?card=4111111111111111&SpiToken=${SPI_TOKEN}`,
  'line-number': 12,
  'column-number': 7,
  'source-file': 'https://tienda.sanmartinsr.com/assets/index-H1Dv2D86.js',
  'status-code': 200,
  'script-sample': `document.getElementById('ptz').value='${SPI_TOKEN}'`,
  ...fields,
} });
const recorder = (start = 1_000) => {
  const lines = [];
  let clock = start;
  const record = createCspReportRecorder({ log: (line) => lines.push(line), now: () => clock });
  return { lines, record, advance: (ms) => { clock += ms; } };
};
const send = (record, body, extra = {}) => record({ body, contentType: 'application/csp-report', userAgent: CHROME_ANDROID, ...extra });

test('a report keeps the directive, origins and our file, never addresses, samples or the person', () => {
  const { lines, record } = recorder();
  const result = send(record, legacy());
  assert.equal(result.logged.length, 1);
  assert.deepEqual(result.logged[0], {
    page: 'https://tienda.sanmartinsr.com/tienda',
    directive: 'script-src-elem',
    blocked: 'https://evil.example',
    disposition: 'report',
    browser: 'Chrome mobile',
    source: 'https://tienda.sanmartinsr.com/assets/index-H1Dv2D86.js',
    line: 12,
    column: 7,
  });
  const logged = lines.join('\n');
  for (const secret of [SPI_TOKEN, '4111111111111111', 'OrderKey123', 'token=abc', 'ana+prueba', 'google.com', 'getElementById', 'SM-A146M', "default-src"]) {
    assert.ok(!logged.includes(secret), `the log keeps "${secret}"`);
  }
  assert.match(lines[0], /^csp-report \{/);
});

test('the BAC iframe report (inline script in the srcdoc frame) is kept as such', () => {
  // Chromium strips the frame's address to "about"; others may send about:srcdoc.
  for (const address of ['about', 'about:srcdoc']) {
    const { record } = recorder();
    const result = send(record, legacy({
      'document-uri': address, 'blocked-uri': 'inline', 'source-file': address, 'script-sample': `submit ${SPI_TOKEN}`,
    }), { userAgent: IPHONE });
    assert.deepEqual(result.logged, [{
      page: 'about:', directive: 'script-src-elem', blocked: 'inline', disposition: 'report', browser: 'Safari mobile', source: 'about:', line: 12, column: 7,
    }], address);
  }
});

test('Reporting API batches are read too; extensions and other sites are dropped', () => {
  const { record } = recorder();
  const batch = JSON.stringify([
    { type: 'csp-violation', url: 'https://admintv.sanmartinsr.com/admintv?x=1', user_agent: CHROME_ANDROID, body: {
      documentURL: 'https://admintv.sanmartinsr.com/admintv?x=1', effectiveDirective: 'connect-src', blockedURL: 'https://api.unknown.example/v1?key=secret', disposition: 'report',
    } },
    { type: 'csp-violation', body: { documentURL: 'https://tienda.sanmartinsr.com/', effectiveDirective: 'script-src-elem', blockedURL: 'chrome-extension://abcdef/inject.js' } },
    { type: 'csp-violation', body: { documentURL: 'https://evil.example/', effectiveDirective: 'script-src-elem', blockedURL: 'inline' } },
    { type: 'deprecation', body: { id: 'x' } },
  ]);
  const result = record({ body: batch, contentType: 'application/reports+json', userAgent: CHROME_ANDROID });
  assert.deepEqual(result.logged.map((entry) => [entry.page, entry.directive, entry.blocked]), [
    ['https://admintv.sanmartinsr.com/admintv', 'connect-src', 'https://api.unknown.example'],
  ]);
  assert.equal(result.ignored, 2);
});

test('the same report is logged once per window, then with how many times it repeated', () => {
  const { lines, record, advance } = recorder();
  for (let i = 0; i < 5; i += 1) send(record, legacy());
  assert.equal(lines.length, 1);
  advance(DEDUPE_MS + 1);
  const later = send(record, legacy());
  assert.equal(later.logged[0].repeatsSinceLast, 4);
  assert.equal(lines.length, 2);
});

test('bad, huge or foreign bodies are dropped without an error', () => {
  const { lines, record } = recorder();
  assert.equal(send(record, '{not json').reason, 'json');
  assert.equal(send(record, 'x'.repeat(MAX_BODY_BYTES + 1)).reason, 'size');
  assert.equal(record({ body: legacy(), contentType: 'text/plain' }).reason, 'type');
  assert.equal(send(record, JSON.stringify({ hello: 'world' })).logged.length, 0);
  assert.equal(send(record, legacy({ 'effective-directive': 'script-src; rm -rf', 'violated-directive': '' })).logged.length, 0);
  assert.equal(send(record, legacy({ 'document-uri': 'https://sanmartinsr.com.evil.example/' })).logged.length, 0);
  assert.equal(lines.length, 0);
  const encoded = send(record, Buffer.from(legacy()).toString('base64'), { isBase64Encoded: true });
  assert.equal(encoded.logged.length, 1, 'base64 bodies from Netlify are read');
});

test('browser families are coarse', () => {
  assert.equal(browserFamily(CHROME_ANDROID), 'Chrome mobile');
  assert.equal(browserFamily(IPHONE), 'Safari mobile');
  assert.equal(browserFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Edge');
  assert.equal(browserFamily('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'), 'Firefox');
  assert.equal(browserFamily(''), 'other');
});

test('the function answers 204 to reports and preflights, 405 to anything else', async () => {
  const warn = console.warn;
  const lines = [];
  console.warn = (line) => lines.push(String(line));
  try {
    const options = await handler({ httpMethod: 'OPTIONS', headers: {} });
    assert.equal(options.statusCode, 204);
    assert.equal(options.headers['Access-Control-Allow-Origin'], '*');
    assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 405);
    const bad = await handler({ httpMethod: 'POST', headers: { 'Content-Type': 'application/csp-report' }, body: '{' });
    assert.equal(bad.statusCode, 204);
    assert.equal(bad.body, undefined, 'no body back');
    const good = await handler({
      httpMethod: 'POST',
      headers: { 'Content-Type': 'application/csp-report; charset=utf-8', 'User-Agent': IPHONE },
      body: legacy({ 'blocked-uri': 'https://function.example/x.js?SpiToken=zz' }),
    });
    assert.equal(good.statusCode, 204);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /"blocked":"https:\/\/function\.example"/);
    assert.match(lines[0], /"browser":"Safari mobile"/);
  } finally {
    console.warn = warn;
  }
});
