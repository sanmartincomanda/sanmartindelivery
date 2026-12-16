import { getFirebaseAdmin } from './_shared/poket.mjs';
import { runGoldExpiry } from './_shared/goldExpiry.mjs';

// Miembro Gold points expiry. Scheduled in netlify.toml (every hour at :17,
// UTC); Netlify runs scheduled functions only on the published site. Off
// unless goldInvoiceSettings.expiry.enabled is true and the activation date
// has passed: then each run reads that settings node and the job state, and
// writes nothing. Scheduled functions stop at 30 seconds, so a run works for
// about 20 and leaves the rest for the next hour; every step is idempotent.
export const handler = async () => {
  try {
    const { database } = getFirebaseAdmin();
    const summary = await runGoldExpiry(database, { deadlineAt: Date.now() + 20_000 });
    return { statusCode: 200, body: JSON.stringify(summary) };
  } catch (error) {
    console.error('gold-expiry error:', error?.message || error);
    return { statusCode: 500, body: JSON.stringify({ error: 'gold-expiry failed' }) };
  }
};
