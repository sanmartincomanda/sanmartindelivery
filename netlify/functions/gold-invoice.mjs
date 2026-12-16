import { getFirebaseAdmin, jsonResponse, verifyFirebaseRequest } from './_shared/poket.mjs';
import { claimGoldInvoice, goldProgramStatus, hashClientIp, previewGoldInvoice } from './_shared/goldInvoiceLedger.mjs';
import { GOLD_CONNECTOR_ACTIONS, runGoldConnectorAction } from './_shared/goldConnectorActions.mjs';
import { GOLD_ADMIN_ACTIONS, runGoldAdminAction } from './_shared/goldInvoiceAdmin.mjs';

// Miembro Gold: points for in-store SICAR invoices through a QR.
// - preview: what the QR is worth. No session needed.
// - claim:   credits the invoice to the signed-in store account, once.
// - status:  { enabled, qrValidityHours } and nothing else. No session, no token.
// - connector_void, connector_return, connector_repair: only the SICAR
//   integrator's account (role service), only its own branch's invoices
//   (_shared/goldConnectorActions.mjs). They work with the program off.
// - adminRecover, adminResolve: exceptional actions of an administrator on one
//   invoice (Delivery Manager); see _shared/goldInvoiceAdmin.mjs.
// Off until goldInvoiceSettings/enabled is true (it starts false): every call
// answers "Programa no disponible". The QR token arrives in the body, never
// in a URL, and is never logged.

const ALLOWED_ORIGINS = new Set([
  'https://tienda.sanmartinsr.com',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
]);

const cors = (event = {}) => {
  const origin = String(event.headers?.origin || event.headers?.Origin || '').trim();
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://tienda.sanmartinsr.com',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};

const clientIp = (headers = {}) =>
  String(
    headers['x-nf-client-connection-ip'] ||
      headers['X-Nf-Client-Connection-Ip'] ||
      String(headers['x-forwarded-for'] || headers['X-Forwarded-For'] || '').split(',')[0] ||
      ''
  ).trim();

const fail = (message, statusCode, code) => {
  throw Object.assign(new Error(message), { statusCode, code });
};

export const handler = async (event) => {
  const headers = cors(event);
  if (event.httpMethod === 'OPTIONS') return jsonResponse(204, {}, headers);
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Metodo no permitido.' }, headers);

  try {
    if (String(event.body || '').length > 1000) fail('Solicitud demasiado grande.', 413, 'TOO_LARGE');
    let body;
    try {
      body = JSON.parse(event.body || '{}');
    } catch {
      fail('Solicitud invalida.', 400, 'INVALID_BODY');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Solicitud invalida.', 400, 'INVALID_BODY');
    const token = String(body.token || '');

    if (body.action === 'status') {
      const { database } = getFirebaseAdmin();
      return jsonResponse(200, await goldProgramStatus(database), headers);
    }
    if (body.action === 'preview') {
      const { database } = getFirebaseAdmin();
      const result = await previewGoldInvoice(database, { token, ipHash: hashClientIp(clientIp(event.headers)) });
      return jsonResponse(200, result, headers);
    }
    if (body.action === 'claim') {
      const decoded = await verifyFirebaseRequest(event);
      const { database } = getFirebaseAdmin();
      return jsonResponse(200, await claimGoldInvoice(database, { uid: decoded.uid, token }), headers);
    }
    if (GOLD_CONNECTOR_ACTIONS.has(body.action)) {
      const decoded = await verifyFirebaseRequest(event);
      const { database } = getFirebaseAdmin();
      return jsonResponse(200, await runGoldConnectorAction(database, { uid: decoded.uid, body }), headers);
    }
    if (GOLD_ADMIN_ACTIONS.has(body.action)) {
      const decoded = await verifyFirebaseRequest(event);
      const { database } = getFirebaseAdmin();
      return jsonResponse(200, await runGoldAdminAction(database, { uid: decoded.uid, body }), headers);
    }
    return fail('Accion invalida.', 400, 'INVALID_ACTION');
  } catch (error) {
    const status = error.statusCode || (String(error.code || '').startsWith('auth/') ? 401 : 500);
    if (status >= 500 && status !== 503) console.error('gold-invoice error:', error?.message || error);
    return jsonResponse(
      status,
      {
        error: status === 500 ? 'No pudimos procesar la factura. Probá de nuevo.' : error.message,
        code: status === 401 ? 'SESSION_REQUIRED' : error.code || 'ERROR',
      },
      headers
    );
  }
};
