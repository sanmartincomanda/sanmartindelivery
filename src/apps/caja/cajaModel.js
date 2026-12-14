/*
 * Puntos Gold cashier app: pure helpers (no React, no Firebase), tested in node.
 *
 * The app only READS goldDisplays/{displayId}, which the SICAR connector writes
 * (contract in docs/gold-sicar-qr-plan.md, section 4, "Nodo de la pantalla").
 * The display writes nothing: a ticket chosen in the till stays in the app.
 * It never shows a customer's name, phone, e-mail, code or balance, even if
 * the node carried them: only reference, time, eligible subtotal, points and
 * status are read.
 */

export const CAJA_TIME_ZONE = 'America/Managua';
export const CLAIM_URL_BASE = 'https://tienda.sanmartinsr.com/gold/factura';
export const IDLE_MS = 3 * 60 * 1000; // approved: back to automatic after 3 minutes without use
export const CLAIMED_MS = 4000; // "Puntos acreditados"
export const CONNECTOR_STALE_MS = 2 * 60 * 1000; // footer says the till is not connected
export const RECOVERED_NOTICE_MS = 15 * 60 * 1000;
export const QR_VALIDITY_MS = 24 * 60 * 60 * 1000;

export const STATUS_LABELS = Object.freeze({
  available: 'Disponible',
  claimed: 'Reclamado',
  expired: 'Vencido',
  online: 'Ya sumó online',
  review: 'En revisión',
});

const KNOWN_STATUSES = new Set(['available', 'claimed', 'expired', 'online', 'review', 'voided']);

// The QR is a link: the camera of any phone opens the claim page. The token
// travels in the fragment, which browsers never send to a server.
export const buildClaimUrl = (token) => `${CLAIM_URL_BASE}#t=${encodeURIComponent(String(token || ''))}`;

const toNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const cleanText = (value, max = 40) => String(value ?? '').trim().slice(0, max);

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAJA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('es-NI', {
  timeZone: CAJA_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const clockFormatter = new Intl.DateTimeFormat('es-NI', {
  timeZone: CAJA_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// 'YYYY-MM-DD' in Managua.
export const dayKey = (ms) => (ms > 0 ? dayFormatter.format(new Date(ms)) : '');
export const formatTime = (ms) => (ms > 0 ? timeFormatter.format(new Date(ms)) : '');
export const formatClock = (ms) => (ms > 0 ? clockFormatter.format(new Date(ms)) : '');
export const previousDayKey = (ms) => dayKey(ms - 24 * 60 * 60 * 1000);

export const formatAmount = (value) =>
  `C$${toNumber(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "hasta las 10:47" today, "hasta mañana a las 10:47" the next day.
export const formatValidUntil = (expiresAt, now) => {
  if (!(expiresAt > 0)) return '';
  const time = formatTime(expiresAt);
  if (dayKey(expiresAt) === dayKey(now)) return `hasta las ${time}`;
  if (dayKey(expiresAt) === dayKey(now + 24 * 60 * 60 * 1000)) return `hasta mañana a las ${time}`;
  return `hasta el ${dayKey(expiresAt).split('-').reverse().slice(0, 2).join('/')} a las ${time}`;
};

/*
 * One ticket as the screen uses it. Only these fields are read from the node.
 * A ticket without a token cannot show a QR, so it is shown as in review.
 */
export const normalizeTicket = (id, raw = {}, now = Date.now()) => {
  if (!raw || typeof raw !== 'object') return null;
  let status = KNOWN_STATUSES.has(raw.status) ? raw.status : 'review';
  if (status === 'voided') return null; // the display withdraws annulled invoices
  const token = typeof raw.token === 'string' && raw.token.length >= 16 ? raw.token : '';
  const generatedAt = toNumber(raw.generatedAt);
  const expiresAt = toNumber(raw.expiresAt) || (generatedAt ? generatedAt + QR_VALIDITY_MS : 0);
  if (status === 'available' && !token) status = 'review';
  if (status === 'available' && expiresAt && now >= expiresAt) status = 'expired';
  const soldAt = toNumber(raw.soldAt) || generatedAt;
  return {
    id: String(id),
    ref: cleanText(raw.ref || id, 24),
    soldAt,
    time: formatTime(soldAt),
    day: dayKey(soldAt),
    amount: formatAmount(raw.eligibleAmount),
    points: Math.max(0, Math.trunc(toNumber(raw.points))),
    status,
    token: status === 'available' ? token : '',
    generatedAt,
    expiresAt,
    recovered: raw.recovered === true,
    recoveredAt: toNumber(raw.recoveredAt),
    orderRef: cleanText(raw.orderRef, 24),
  };
};

const toIdList = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort((a, b) => toNumber(a) - toNumber(b) || a.localeCompare(b))
      .map((key) => String(value[key]))
      .filter(Boolean);
  }
  return [];
};

/*
 * The whole node, ready for the screen. `now` is the server time
 * (Date.now() + .info/serverTimeOffset), never the laptop clock alone.
 */
export const normalizeDisplayNode = (raw, now = Date.now()) => {
  if (!raw || typeof raw !== 'object') return null;
  const tickets = Object.entries(raw.tickets && typeof raw.tickets === 'object' ? raw.tickets : {})
    .map(([id, ticket]) => normalizeTicket(id, ticket, now))
    .filter(Boolean)
    .sort((a, b) => b.soldAt - a.soldAt || b.ref.localeCompare(a.ref));
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const today = dayKey(now);
  const yesterday = previousDayKey(now);
  return {
    label: cleanText(raw.label, 48),
    programEnabled: raw.programEnabled === true,
    lastConnectorSyncAt: toNumber(raw.lastConnectorSyncAt),
    current: raw.current ? String(raw.current) : '',
    queue: toIdList(raw.queue).filter((id) => byId.has(id)),
    byId,
    today: tickets.filter((ticket) => ticket.day === today),
    yesterday: tickets.filter((ticket) => ticket.day === yesterday),
  };
};

// What the automatic stage shows: the connector's current invoice, then the
// queue. Claimed, expired, review and recovered tickets never go on stage by
// themselves; an online invoice shows its message.
export const pickAutomatic = (node, skip = new Set()) => {
  if (!node) return '';
  for (const id of [node.current, ...node.queue]) {
    const ticket = node.byId.get(id);
    if (!ticket || skip.has(id) || ticket.recovered) continue;
    if (ticket.status === 'available' || ticket.status === 'online') return id;
  }
  return '';
};

export const waitingCount = (node, stageId = '') =>
  node ? node.queue.filter((id) => id !== stageId && node.byId.get(id)?.status === 'available').length : 0;

export const recentlyRecovered = (node, now = Date.now()) =>
  node ? node.today.filter((ticket) => ticket.recovered && ticket.recoveredAt && now - ticket.recoveredAt < RECOVERED_NOTICE_MS) : [];

// Footer line about the SICAR connector of this till.
export const connectorReading = ({ online, lastConnectorSyncAt }, now = Date.now()) => {
  if (!online) return { text: 'Sin conexión', off: true };
  if (!lastConnectorSyncAt) return { text: 'Esperando la primera lectura de la caja', off: true };
  if (now - lastConnectorSyncAt > CONNECTOR_STALE_MS) {
    return { text: `Sin conexión con la caja desde ${formatTime(lastConnectorSyncAt)}`, off: true };
  }
  return { text: `Conectado · última lectura ${formatClock(lastConnectorSyncAt)}`, off: false };
};

// Share of the 24 h still left, for the thin bar under the QR.
export const remainingShare = (ticket, now = Date.now()) => {
  if (!ticket?.expiresAt || !ticket.generatedAt) return 0;
  const total = ticket.expiresAt - ticket.generatedAt;
  return total > 0 ? Math.max(0, Math.min(1, (ticket.expiresAt - now) / total)) : 0;
};
