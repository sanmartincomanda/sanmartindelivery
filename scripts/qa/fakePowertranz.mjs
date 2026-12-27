// A local stand-in for Powertranz, for tests only. It answers the endpoints the
// BAC flow uses (spi/auth, spi/payment, capture, void, refund, Transactions)
// with the shapes from the Powertranz guide, checks the merchant headers and
// keeps the money rules: capture at most what was authorized, once; void only
// before capture; refund at most what was captured.
//
// `fake.once(endpoint, mode)` changes the next answer of one endpoint:
//   'decline'  Approved false
//   'hang'     do the operation but answer after the client gave up
//   'error500' answer HTTP 500 without doing anything
//   'mismatch' (spi/payment only) approve a different amount
//   'notoken'  (spi/payment only) approve without a card token, even if asked
//
// A reserve asked with Tokenize gets a PanToken on its approved spi/payment
// answer (as public Powertranz integrations show it; not confirmed for our
// account), with the card's MaskedPan and CardExpiration.
import http from 'node:http';
import crypto from 'node:crypto';

// `hostedPage(request, spiToken)` returns the RedirectData html, for browser
// tests that need a page with a button (scripts/testBacTienda.mjs).
// `gatewayPage({ token, transaction, fields })` serves Powertranz's own page at
// /hpp/{token}, on this server's origin, without merchant headers, like the
// real hosted page that RedirectData opens; `fields` is what was posted to it, and
// `transaction.threeDsProblems` what 3D Secure would refuse. `paymentExtras` adds fields to an
// approved spi/payment answer (card details a bank could send back).
// What 3D Secure refuses in the billing data, as public Powertranz integrations
// document it (not confirmed with Powertranz): staging answered 3D3 "3DS2 error"
// for our first requests. An empty list means 3D Secure can run.
export const threeDsProblems = (body = {}) => {
  const address = body?.BillingAddress || {};
  const problems = [];
  for (const field of ['FirstName', 'LastName']) {
    if (address[field] !== undefined && !/^[A-Za-z0-9' -]{0,30}$/.test(String(address[field]))) problems.push(field);
  }
  if (address.PhoneNumber !== undefined && !/^\d{10,15}$/.test(String(address.PhoneNumber))) problems.push('PhoneNumber');
  if (address.EmailAddress !== undefined && !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/.test(String(address.EmailAddress))) problems.push('EmailAddress');
  if (String(address.EmailAddress || '').length > 50) problems.push('EmailAddress');
  if (!address.PhoneNumber && !address.EmailAddress) problems.push('PhoneNumber or EmailAddress');
  const group = ['Line1', 'City', 'CountryCode'];
  if (group.some((field) => address[field] !== undefined) && !group.every((field) => String(address[field] || '').trim())) {
    problems.push('Line1, City and CountryCode');
  }
  return problems;
};

export const startFakePowertranz = async ({
  powerTranzId, powerTranzPassword, hangMs = 1500, hostedPage = null, gatewayPage = null, paymentExtras = {},
} = {}) => {
  const transactions = new Map();
  const tokens = new Map();
  const queued = new Map();
  const calls = [];

  const takeMode = (endpoint) => {
    const list = queued.get(endpoint) || [];
    const mode = list.shift();
    queued.set(endpoint, list);
    return mode || 'ok';
  };

  const reply = (res, status, payload, delay = 0) => {
    setTimeout(() => {
      if (res.destroyed) return;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    }, delay);
  };
  const declined = (transaction, message, code = '05') => ({
    Approved: false,
    IsoResponseCode: code,
    ResponseMessage: message,
    TransactionIdentifier: transaction?.id || '',
  });

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const path = url.pathname.replace(/^\/api/i, '').toLowerCase();
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      calls.push({ method: req.method, path, body, headers: req.headers });

      if (gatewayPage && path.startsWith('/hpp/')) {
        const token = decodeURIComponent(url.pathname.split('/').pop());
        const form = String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded');
        const fields = form ? Object.fromEntries(new URLSearchParams(raw)) : {};
        const html = gatewayPage({ token, transaction: transactions.get(tokens.get(token)) || null, fields });
        res.writeHead(html ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html || 'Not found');
      }

      if (req.headers['powertranz-powertranzid'] !== powerTranzId || req.headers['powertranz-powertranzpassword'] !== powerTranzPassword) {
        return reply(res, 401, { Errors: [{ Code: '1', Message: 'Unauthorized' }] });
      }
      const endpoint = path.startsWith('/transactions/') ? 'transactions' : path.slice(1);
      const mode = takeMode(endpoint);
      if (mode === 'error500') return reply(res, 500, { Errors: [{ Code: '500', Message: 'Internal error' }] });
      const delay = mode === 'hang' ? hangMs : 0;

      if (req.method === 'POST' && path === '/spi/auth') {
        const valid = body?.TransactionIdentifier && Number(body.TotalAmount) > 0 && body.ThreeDSecure === true &&
          /^(PTZ\/)?[A-Za-z0-9]+$/.test(String(body?.ExtendedData?.HostedPage?.PageSet || '')) && body?.ExtendedData?.MerchantResponseUrl && !body.Source;
        if (!valid) return reply(res, 400, { Errors: [{ Code: '400', Message: 'Invalid request' }] });
        const token = `spi_${crypto.randomBytes(12).toString('hex')}`;
        transactions.set(body.TransactionIdentifier, {
          id: body.TransactionIdentifier, orderId: body.OrderIdentifier, amount: Number(body.TotalAmount),
          currency: body.CurrencyCode, state: 'pending', captured: 0, refunded: 0, token, paymentCalls: 0,
          responseUrl: body.ExtendedData.MerchantResponseUrl, threeDsProblems: threeDsProblems(body),
          tokenize: body.Tokenize === true,
        });
        tokens.set(token, body.TransactionIdentifier);
        return reply(res, 200, {
          TransactionType: 1, Approved: false, TransactionIdentifier: body.TransactionIdentifier,
          TotalAmount: Number(body.TotalAmount), CurrencyCode: body.CurrencyCode, IsoResponseCode: 'SP4',
          ResponseMessage: 'SPI Preprocessing complete', OrderIdentifier: body.OrderIdentifier,
          RedirectData: hostedPage ? hostedPage(body, token) : `<html><body><form id="hpp">Pagina alojada de prueba ${body.TransactionIdentifier}</form></body></html>`,
          SpiToken: token,
        }, delay);
      }

      if (req.method === 'POST' && path === '/spi/payment') {
        const token = typeof body === 'string' ? body : body?.SpiToken;
        const transaction = transactions.get(tokens.get(token));
        if (!transaction) return reply(res, 200, declined(null, 'Invalid SpiToken', 'SP2'));
        transaction.paymentCalls++;
        if (transaction.state !== 'pending') return reply(res, 200, declined(transaction, 'Token already used', 'SP3'), delay);
        if (mode === 'decline') {
          transaction.state = 'declined';
          return reply(res, 200, declined(transaction, 'Do not honour'), delay);
        }
        transaction.state = 'authorized';
        const cardToken = transaction.tokenize && mode !== 'notoken'
          ? { PanToken: `ptok_${crypto.randomBytes(10).toString('hex')}`, MaskedPan: '401200******0071', CardExpiration: '2812' }
          : {};
        const extras = mode === 'notoken'
          ? Object.fromEntries(Object.entries(paymentExtras).filter(([key]) => !/token/i.test(key)))
          : paymentExtras;
        transaction.cardToken = cardToken.PanToken || '';
        return reply(res, 200, {
          TransactionType: 1, Approved: true, AuthorizationCode: '123456', TransactionIdentifier: transaction.id,
          TotalAmount: mode === 'mismatch' ? transaction.amount + 1 : transaction.amount, CurrencyCode: transaction.currency,
          RRN: '000000000001', CardBrand: 'Visa', IsoResponseCode: '00', ResponseMessage: 'Transaction is approved',
          OrderIdentifier: transaction.orderId, RiskManagement: { ThreeDSecure: { AuthenticationStatus: 'Y', Eci: '05' } },
          ...extras,
          ...cardToken,
        }, delay);
      }

      if (req.method === 'POST' && ['/capture', '/void', '/refund'].includes(path)) {
        const transaction = transactions.get(body?.TransactionIdentifier);
        if (!transaction) return reply(res, 200, declined(null, 'Transaction not found', '12'), delay);
        if (mode === 'decline') return reply(res, 200, declined(transaction, 'Declined by test'), delay);
        const amount = Number(body.TotalAmount || 0);
        if (path === '/capture') {
          if (transaction.state !== 'authorized') return reply(res, 200, declined(transaction, 'Not capturable', '12'), delay);
          if (!(amount > 0) || amount > transaction.amount + 0.004) return reply(res, 200, declined(transaction, 'Over capture', '13'), delay);
          transaction.state = 'captured';
          transaction.captured = amount;
        } else if (path === '/void') {
          if (transaction.state !== 'authorized') return reply(res, 200, declined(transaction, 'Not voidable', '12'), delay);
          transaction.state = 'voided';
        } else {
          if (body.Refund !== true || transaction.state !== 'captured') return reply(res, 200, declined(transaction, 'Not refundable', '12'), delay);
          if (!(amount > 0) || transaction.refunded + amount > transaction.captured + 0.004) return reply(res, 200, declined(transaction, 'Over refund', '13'), delay);
          transaction.refunded += amount;
        }
        return reply(res, 200, {
          Approved: true, IsoResponseCode: '00', ResponseMessage: 'Transaction is approved',
          TransactionIdentifier: transaction.id, TotalAmount: amount,
        }, delay);
      }

      if (req.method === 'GET' && endpoint === 'transactions') {
        const transaction = transactions.get(decodeURIComponent(url.pathname.split('/').pop()));
        if (!transaction) return reply(res, 404, { Errors: [{ Code: '404', Message: 'Not found' }] });
        return reply(res, 200, {
          TransactionIdentifier: transaction.id, Approved: ['authorized', 'captured', 'voided'].includes(transaction.state),
          IsoResponseCode: transaction.state === 'declined' ? '05' : '00', TotalAmount: transaction.amount, TransactionType: 1,
        });
      }
      return reply(res, 404, { Errors: [{ Code: '404', Message: 'Unknown endpoint' }] });
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/api`,
    origin: `http://127.0.0.1:${port}`,
    calls,
    transactions,
    once: (endpoint, mode) => queued.set(endpoint, [...(queued.get(endpoint) || []), mode]),
    tokenFor: (transactionId) => transactions.get(transactionId)?.token,
    countCalls: (path, predicate = () => true) => calls.filter((call) => call.path === path && predicate(call)).length,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
};
