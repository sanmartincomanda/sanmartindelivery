// Card payments with BAC (Powertranz). POST { action, ... } with a Firebase ID
// token. See netlify/functions/_shared/bacPayments.mjs for the flow.
//
//   config   customer  is BAC available for me, and with what margin
//   start    customer  reserve on the hosted page { orderKey }
//   status   customer of the order or staff { orderKey }
//   switch_method  customer  pay another way while the card is not authorized
//            { orderKey, method: TARJETA | LINK DE PAGO | EFECTIVO }
//   capture  staff     charge the final weighed total { orderKey }
//   void     staff when the order is cancelled; admins any time with a reason
//   refund   admin     { orderKey, reason, amount? }
//   verify   staff     look the transaction up in Powertranz { orderKey }
//   resolve  admin     settle a payment after checking the portal { orderKey, status, note }
import { corsHeaders, getFirebaseAdmin, jsonResponse, verifyFirebaseRequest } from './_shared/poket.mjs';
import {
  authorizeStaff,
  captureBacPayment,
  getBacConfig,
  isAvailableFor,
  isBacConfigured,
  readBacSettings,
  readPaymentFor,
  refundBacPayment,
  requireAdmin,
  resolveBacPayment,
  startBacPayment,
  switchBacPaymentMethod,
  verifyBacPayment,
  voidBacPayment,
} from './_shared/bacPayments.mjs';

const fail = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};

// Comanda calls from the staff domains (src/services/bacPayments.js).
const STAFF_ORIGINS = new Set(['https://admintv.sanmartinsr.com', 'https://cocina.sanmartinsr.com']);
const bacCorsHeaders = (event) => {
  const headers = corsHeaders(event);
  const origin = String(event?.headers?.origin || event?.headers?.Origin || '').trim();
  return STAFF_ORIGINS.has(origin) ? { ...headers, 'Access-Control-Allow-Origin': origin } : headers;
};

export const handler = async (event) => {
  const headers = bacCorsHeaders(event);
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Metodo no permitido', code: 'METHOD_NOT_ALLOWED' }, headers);

  try {
    const raw = event.isBase64Encoded ? Buffer.from(String(event.body || ''), 'base64').toString('utf8') : String(event.body || '');
    if (raw.length > 2000) fail('Solicitud demasiado grande.', 413, 'TOO_LARGE');
    let body;
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      fail('Solicitud invalida.', 400, 'INVALID_BODY');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Solicitud invalida.', 400, 'INVALID_BODY');
    const action = String(body.action || '');
    if (!['config', 'start', 'status', 'switch_method', 'capture', 'void', 'refund', 'verify', 'resolve'].includes(action)) {
      fail('Accion invalida.', 400, 'INVALID_ACTION');
    }

    let decoded;
    try {
      decoded = await verifyFirebaseRequest(event);
    } catch {
      fail('Sesion requerida', 401, 'SESSION_REQUIRED');
    }
    const uid = decoded.uid;
    const { database } = getFirebaseAdmin();
    const orderKey = String(body.orderKey || '').trim();

    if (action === 'config') {
      const settings = await readBacSettings(database);
      return jsonResponse(200, {
        available: isBacConfigured() && isAvailableFor(settings, uid),
        marginPercent: settings.marginPercent,
        maxScheduleDays: settings.maxScheduleDays,
        windowMinutes: settings.cardWindowMinutes,
      }, headers);
    }
    if (action === 'switch_method') {
      return jsonResponse(200, await switchBacPaymentMethod({ database, uid, orderKey, method: body.method }), headers);
    }
    if (action === 'status') {
      return jsonResponse(200, await readPaymentFor(database, uid, orderKey), headers);
    }
    if (action === 'resolve') {
      await requireAdmin(database, uid);
      return jsonResponse(200, await resolveBacPayment({ database, orderKey, by: uid, status: String(body.status || ''), note: body.note }), headers);
    }

    const config = getBacConfig();
    if (action === 'start') {
      // saveCard only counts in the lab, against staging (canProbeCardToken).
      return jsonResponse(200, await startBacPayment({ database, config, uid, orderKey, saveCard: body.saveCard === true }), headers);
    }
    if (action === 'refund') {
      await requireAdmin(database, uid);
      return jsonResponse(200, await refundBacPayment({ database, config, orderKey, by: uid, reason: body.reason, amount: body.amount }), headers);
    }

    const { role } = await authorizeStaff(database, uid, orderKey);
    if (action === 'capture') {
      return jsonResponse(200, await captureBacPayment({ database, config, orderKey, by: uid }), headers);
    }
    if (action === 'verify') {
      return jsonResponse(200, await verifyBacPayment({ database, config, orderKey, by: uid }), headers);
    }
    // void
    const isAdmin = role.role === 'admin';
    const reason = String(body.reason || '').trim();
    if (isAdmin && body.force === true && reason.length < 5) fail('Escribe el motivo para liberar la tarjeta.', 400, 'REASON_REQUIRED');
    return jsonResponse(200, await voidBacPayment({
      database, config, orderKey, by: uid, reason, requireCancelled: !(isAdmin && body.force === true),
    }), headers);
  } catch (error) {
    const statusCode = Number(error.statusCode || 500);
    if (error.code === 'BAC_NOT_CONFIGURED') {
      // Which variable is missing is for the logs, not for customers.
      console.error('bac-payment:', error.message);
      return jsonResponse(503, { error: 'El pago con tarjeta BAC no esta disponible.', code: error.code }, headers);
    }
    if (error.uncertain) {
      return jsonResponse(502, { error: 'Powertranz no respondio. Intenta de nuevo.', code: error.code }, headers);
    }
    return jsonResponse(statusCode, {
      error: statusCode >= 500 && !error.code ? 'No se pudo procesar el pago.' : error.message,
      code: error.code || 'BAC_PAYMENT_ERROR',
    }, headers);
  }
};
