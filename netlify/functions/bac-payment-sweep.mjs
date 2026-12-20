// BAC (Powertranz) sweep, every 15 minutes (netlify.toml). Captures orders
// whose final weighed total is ready, voids cancelled ones, expires card pages
// left open and flags payments that need a person. Does nothing until the BAC
// variables exist in Netlify.
import { getFirebaseAdmin } from './_shared/poket.mjs';
import { getBacConfig, isBacConfigured, sweepBacPayments } from './_shared/bacPayments.mjs';

export const handler = async () => {
  if (!isBacConfigured()) return { statusCode: 200, body: JSON.stringify({ skipped: 'not_configured' }) };
  try {
    const { database } = getFirebaseAdmin();
    const summary = await sweepBacPayments({ database, config: getBacConfig() });
    console.log('bac-payment-sweep', JSON.stringify(summary));
    return { statusCode: 200, body: JSON.stringify(summary) };
  } catch (error) {
    console.error('bac-payment-sweep failed:', error.message);
    return { statusCode: 500, body: JSON.stringify({ error: 'sweep_failed' }) };
  }
};
