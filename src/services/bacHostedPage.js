// Powertranz answers /spi/auth with RedirectData: an HTML page of its own that
// has to run as is, scripts included (it opens the hosted card page, or is the
// card page). Copying its form and submitting it ourselves does not work: in
// staging Powertranz answered "Invalid transaction" at once, without showing
// the card page, because its script never ran.
//
// The store never runs that HTML on its own origin either. It posts it, with the
// ticket our server signed for it, into the card iframe, to bac-hosted-frame
// (netlify/functions/bac-hosted-frame.mjs). That function shows it only if it
// is exactly what Powertranz answered for this order, in a sandbox with an
// origin of its own, so the bank's scripts cannot reach the store.

export const BAC_FRAME_MAX_CHARS = 400_000;

// The hidden form BacCardPayment.jsx submits into its iframe:
// { action, method, fields: [[name, value], ...] }, or null if the answer
// cannot be shown (then the store opens nothing).
export const bacHostedFrameForm = ({ orderKey, redirectData, frameTicket } = {}, frameUrl) => {
  const html = typeof redirectData === 'string' ? redirectData : '';
  const ticket = String(frameTicket || '');
  const key = String(orderKey || '');
  if (!html.trim() || html.length > BAC_FRAME_MAX_CHARS) return null;
  if (!/^\d{13}\.[A-Za-z0-9_-]{43}$/.test(ticket) || !/^[A-Za-z0-9_-]{1,120}$/.test(key)) return null;
  let action;
  try {
    action = new URL(String(frameUrl || ''));
  } catch {
    return null;
  }
  const local = action.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(action.hostname);
  if (action.protocol !== 'https:' && !local) return null;
  return { action: action.href, method: 'post', fields: [['orderKey', key], ['ticket', ticket], ['redirectData', html]] };
};
