// MerchantResponseUrl for BAC (Powertranz). Powertranz's hosted page posts
// SpiToken + Response here from the customer's browser, inside the payment
// iframe. The post only says which payment to look at: completeBacPayment asks
// Powertranz for the real result. The page tells the store (postMessage, no
// sensitive data) and offers a link back for a full-page visit.
//
// Powertranz loads this page inside a frame of its own hosted page, which sits
// in the store's iframe: store > Powertranz > this page. So Powertranz's origin
// must be allowed to frame it, and the store is window.top, not window.parent.
import { getFirebaseAdmin } from './_shared/poket.mjs';
import { bacGatewayOrigin, completeBacPayment, getBacConfig } from './_shared/bacPayments.mjs';

const STORE_FRAME_ANCESTORS = ["'self'", 'https://tienda.sanmartinsr.com', 'capacitor://localhost', 'https://localhost'];

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const money = (value) =>
  `C$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const DECLINE_COPY = {
  '3DS_FAILED': ['Tu banco no confirmó la tarjeta', 'Intenta de nuevo o elige otro método de pago.'],
  '3DS_UNAVAILABLE': ['Tu banco no pudo verificar la tarjeta en este momento', 'Intenta de nuevo en unos minutos o elige otro método de pago.'],
  CARD_NOT_3DS: ['Esta tarjeta no tiene la verificación de seguridad que pedimos', 'Usa otra tarjeta o elige otro método de pago.'],
  '3DS_ERROR': ['No se completó la verificación de tu banco', 'Intenta de nuevo o elige otro método de pago.'],
  ISSUER_DECLINED: ['Tu banco no aprobó el pago', 'Usa otra tarjeta o elige otro método de pago.'],
};

export const pageCopy = (result = {}) => {
  if (result.outcome === 'authorized') {
    return {
      tone: 'ok',
      title: 'Tarjeta autorizada',
      text: result.reservedAmount
        ? `Reservamos ${money(result.reservedAmount)}. Te cobraremos solo el total final de tu pedido; lo que no se use se libera según los tiempos de tu banco.`
        : 'Te cobraremos solo el total final de tu pedido.',
    };
  }
  if (result.outcome === 'declined') {
    const [title, text] = DECLINE_COPY[result.reason] || DECLINE_COPY.ISSUER_DECLINED;
    return { tone: 'error', title, text };
  }
  if (result.outcome === 'verifying') {
    return { tone: 'wait', title: 'Estamos confirmando tu pago', text: 'No vuelvas a pagar. Revisa el estado en tu pedido en unos minutos.' };
  }
  return { tone: 'wait', title: 'Este intento de pago ya no está activo', text: 'Vuelve a tu pedido para ver cómo quedó el pago.' };
};

const returnLink = (returnOrigin, result) => {
  const url = new URL(returnOrigin);
  const branch = String(result.storeBranchId || '').toLowerCase();
  if (/^[a-z0-9-]{1,40}$/.test(branch)) url.pathname = `/${branch}`;
  url.searchParams.set('bac', 'return');
  if (result.orderKey) url.searchParams.set('pedido', result.orderKey);
  return url.toString();
};

export const renderPage = (result, returnOrigin) => {
  const copy = pageCopy(result);
  const message = JSON.stringify({ source: 'sanmartin-bac', orderKey: result.orderKey || '', outcome: result.outcome || 'unknown' })
    .replace(/</g, '\\u003c');
  const color = { ok: '#146c43', error: '#b42318', wait: '#1d4ed8' }[copy.tone];
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(copy.title)}</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2937; background: #fff; }
  main { max-width: 26rem; margin: 0 auto; padding: 2.5rem 1.25rem; text-align: center; }
  h1 { font-size: 1.25rem; line-height: 1.3; margin: 0 0 .75rem; color: ${color}; }
  p { font-size: 1rem; line-height: 1.5; margin: 0 0 1.5rem; }
  a { display: inline-block; padding: .75rem 1.25rem; border-radius: .5rem; background: #0b3d91; color: #fff; text-decoration: none; font-weight: 600; }
  a:focus-visible { outline: 3px solid #f59e0b; outline-offset: 2px; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(copy.title)}</h1>
  <p>${escapeHtml(copy.text)}</p>
  <a href="${escapeHtml(returnLink(returnOrigin, result))}" target="_top">Volver a la tienda</a>
</main>
<script>
  try { if (window.top && window.top !== window) window.top.postMessage(${message}, '*'); } catch (error) {}
</script>
</body>
</html>`;
};

const parseFields = (event) => {
  const raw = event.isBase64Encoded ? Buffer.from(String(event.body || ''), 'base64').toString('utf8') : String(event.body || '');
  if (raw.length > 20000) return {};
  const type = String(event.headers?.['content-type'] || event.headers?.['Content-Type'] || '').toLowerCase();
  if (type.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
};

export const frameAncestors = (env = process.env) => [...new Set([
  ...STORE_FRAME_ANCESTORS,
  bacGatewayOrigin(env),
  ...String(env.BAC_FRAME_ANCESTORS || '').split(',').map((value) => value.trim()).filter((value) => /^https:\/\/[a-z0-9.-]+$/i.test(value)),
].filter(Boolean))];

const pageHeaders = () => ({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    "script-src 'unsafe-inline'",
    `frame-ancestors ${frameAncestors().join(' ')}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
});

export const handler = async (event) => {
  const returnOrigin = String(process.env.BAC_RETURN_ORIGIN || 'https://tienda.sanmartinsr.com').replace(/\/$/, '');
  if (event.httpMethod !== 'POST') {
    return { statusCode: 200, headers: pageHeaders(), body: renderPage({ outcome: 'unknown' }, returnOrigin) };
  }
  let result = { outcome: 'unknown' };
  try {
    const config = getBacConfig();
    const { database } = getFirebaseAdmin();
    result = await completeBacPayment({ database, config, fields: parseFields(event) });
  } catch (error) {
    console.error('bac-payment-response:', error.code || '', error.message);
    result = { outcome: 'verifying' };
  }
  return { statusCode: 200, headers: pageHeaders(), body: renderPage(result, returnOrigin) };
};
