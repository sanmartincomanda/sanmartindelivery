// The bank's page inside the store's payment frame (BAC, Powertranz).
//
// Powertranz answers the start of a payment with RedirectData: an HTML page of
// its own that has to run as is, scripts included (it opens the hosted card
// page, or is the card page). The store posts it here, into its payment frame,
// with the ticket bac-payment signed for it, and this answers it back as a page
// of its own:
// - only if the ticket matches exactly that HTML and that order, for a few
//   minutes (it cannot be used to show anything else);
// - in a sandbox: the page gets an origin of its own, so its scripts cannot
//   read or change the store, its session or its data;
// - only inside a frame of the store (frame-ancestors) and never cached.
// Nothing is read from or written to the database here.
import {
  STORE_FRAME_ANCESTORS, getBacConfig, verifyHostedFrame, normalizeHostedFrame, HOSTED_FRAME_MAX_CHARS,
} from './_shared/bacPayments.mjs';

export const HOSTED_FRAME_POLICY = [
  // No allow-same-origin: an origin of its own, apart from the store's.
  'sandbox allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox',
  "default-src https:",
  "script-src https: 'unsafe-inline' 'unsafe-eval'",
  "style-src https: 'unsafe-inline'",
  'img-src https: data:',
  'font-src https: data:',
  'connect-src https:',
  'frame-src https:',
  'form-action https:',
  "object-src 'none'",
  `frame-ancestors ${STORE_FRAME_ANCESTORS.join(' ')}`,
].join('; ');

const refusal = (statusCode, text) => ({
  statusCode,
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors ${STORE_FRAME_ANCESTORS.join(' ')}`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  },
  body: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<style>body{margin:0;font-family:system-ui,sans-serif;color:#1f2937}p{max-width:24rem;margin:2.5rem auto;padding:0 1.25rem;text-align:center;line-height:1.5}</style>
</head><body><p>${text}</p></body></html>`,
});

const readForm = (event) => {
  const raw = event.isBase64Encoded ? Buffer.from(String(event.body || ''), 'base64').toString('utf8') : String(event.body || '');
  // RedirectData plus the order key and ticket, form-encoded.
  if (raw.length > HOSTED_FRAME_MAX_CHARS * 3 + 1000) return null;
  const type = String(event.headers?.['content-type'] || event.headers?.['Content-Type'] || '').toLowerCase();
  if (!type.includes('application/x-www-form-urlencoded')) return null;
  return Object.fromEntries(new URLSearchParams(raw));
};

export const handler = async (event, { now = Date.now() } = {}) => {
  if (event.httpMethod !== 'POST') return refusal(405, 'Abre el pago con tarjeta desde tu pedido.');
  // Browsers say where the page will go: only into a frame.
  const destination = String(event.headers?.['sec-fetch-dest'] || '').toLowerCase();
  if (destination && destination !== 'iframe') return refusal(403, 'Abre el pago con tarjeta desde tu pedido.');
  const fields = readForm(event);
  if (!fields) return refusal(400, 'No pudimos abrir la página de pago de BAC. Vuelve a tu pedido e intenta de nuevo.');
  let config;
  try {
    config = getBacConfig();
  } catch (error) {
    console.error('bac-hosted-frame:', error.code || '', error.message);
    return refusal(503, 'El pago con tarjeta no está disponible en este momento.');
  }
  const ok = verifyHostedFrame(config, { orderKey: fields.orderKey, html: fields.redirectData, ticket: fields.ticket, now });
  if (!ok) return refusal(403, 'Esta página de pago ya no es válida. Vuelve a tu pedido e intenta de nuevo.');
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': HOSTED_FRAME_POLICY,
      'X-Content-Type-Options': 'nosniff',
      // In its own origin the page posts to Powertranz with Origin "null": the
      // Referer still says it comes from our domain (the domain only, no path).
      'Referrer-Policy': 'strict-origin',
    },
    // As Powertranz sent it (the browser changed only its line breaks).
    body: normalizeHostedFrame(fields.redirectData),
  };
};
