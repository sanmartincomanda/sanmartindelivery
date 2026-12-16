// Miembro Gold points expiry (owner decision 9, docs/gold-sicar-qr-plan.md):
// after 3 months without earning, online or in store and never counted from
// before the activation, 100 points a month leave the available balance,
// stopping at 0 and never touching points reserved for a reward. A week
// before, storeRewardAccounts/{uid}/goldExpiryNotice = { at, points } warns
// the customer. Each deduction is one "Vencimiento" movement.
//
// Runs with the Firebase Admin SDK from the scheduled function gold-expiry,
// on the server clock. Off unless goldInvoiceSettings.expiry.enabled is true
// and activationAt has passed. It never downloads the accounts as a whole:
//   - due accounts come from an indexed query on goldExpiryCheckAt, which the
//     earning paths, manual additions and released reservations set;
//   - once per activation and expiry settings, a paged pass marks the
//     accounts that hold points (the only full read; see the plan).
// Every step is keyed (exp_{anchorAt}_{period}), so a run cut at any point
// is completed by the next one and a repeated run changes nothing.
import {
  GOLD_EXPIRY_TRANSACTION_TYPE,
  GOLD_PATHS,
  normalizeGoldInvoiceSettings,
  planGoldExpiry,
} from '../../../src/services/goldInvoiceCore.js';

export const GOLD_EXPIRY_SEED_PAGE = 200;

const settingsKey = (settings) =>
  [
    settings.activationAt,
    settings.expiry.inactivityMonths,
    settings.expiry.monthlyPoints,
    settings.expiry.warningDays,
  ].join('|');

const hasHolds = (account = {}) =>
  Boolean(account?.holds && typeof account.holds === 'object' && Object.keys(account.holds).length > 0);

const createOnce = (ref, value) => ref.transaction((current) => (current ? undefined : value));

export const expiryMovement = ({ uid, key, entry, monthlyPoints, inactivityMonths }) => ({
  customerId: uid,
  orderKey: '',
  rewardId: '',
  rewardName: '',
  type: GOLD_EXPIRY_TRANSACTION_TYPE,
  status: 'applied',
  points: entry.points,
  signedPoints: -entry.points,
  balanceBefore: entry.balanceBefore,
  balanceAfter: entry.balanceAfter,
  note: `Vencimiento: ${monthlyPoints} puntos por cada mes después de ${inactivityMonths} meses sin acumular.`,
  rewardSnapshot: null,
  source: 'gold_expiry',
  expiryKey: key,
  period: entry.period,
  anchorAt: entry.anchorAt,
  dueAt: entry.dueAt,
  createdAt: entry.appliedAt,
});

// One account: apply what is due, warn, write the movements, then schedule
// the next look. Returns what changed.
export const expireAccount = async (database, { uid, now, settings, notBefore = 0 }) => {
  const accountRef = database.ref(`${GOLD_PATHS.accounts}/${uid}`);
  let plan = null;
  const result = await accountRef.transaction((current) => {
    plan = null;
    // The first run may only see the local cache: writing null back makes the
    // server answer with the account it holds (null stays null).
    if (current == null) return null;
    // A record with no balance and no customer is not an account: only take it
    // off the index, so it does not come back every run.
    if (!('pointsBalance' in current) && !current.customerId) {
      const rest = { ...current };
      delete rest.goldExpiryCheckAt;
      return Object.keys(rest).length > 0 ? rest : null;
    }
    plan = planGoldExpiry({
      account: current,
      now,
      activationAt: settings.activationAt,
      settings: settings.expiry,
      notBefore,
    });
    return plan.account;
  });
  if (!result.committed || !plan) return null;

  const saved = result.snapshot.val() || {};
  const unrecorded = saved.goldExpiryState?.unrecorded || {};
  const recorded = [];
  for (const [key, entry] of Object.entries(unrecorded)) {
    await createOnce(
      database.ref(`${GOLD_PATHS.transactions}/${uid}/${key}`),
      expiryMovement({
        uid,
        key,
        entry,
        monthlyPoints: settings.expiry.monthlyPoints,
        inactivityMonths: settings.expiry.inactivityMonths,
      })
    );
    recorded.push(key);
  }

  if (recorded.length > 0) {
    await accountRef.transaction((current) => {
      if (current == null) return null;
      const state = current.goldExpiryState && typeof current.goldExpiryState === 'object' ? current.goldExpiryState : {};
      const left = { ...(state.unrecorded || {}) };
      recorded.forEach((key) => {
        delete left[key];
      });
      const next = {
        ...current,
        goldExpiryState: { ...state, unrecorded: Object.keys(left).length > 0 ? left : null },
      };
      // Something that happened meanwhile (an earn, a released reservation)
      // set a later check: keep it.
      if (Object.keys(left).length === 0 && (Number(current.goldExpiryCheckAt) || 0) <= now) {
        next.goldExpiryCheckAt = plan.nextCheckAt || null;
      }
      return next;
    });
  }

  return {
    uid,
    expiredPoints: recorded.reduce((sum, key) => sum + (Number(unrecorded[key]?.points) || 0), 0),
    movements: recorded,
    warned: Boolean(plan.notice),
    nextCheckAt: plan.nextCheckAt || 0,
  };
};

// Marks, once per activation and expiry settings, every account that holds
// points (available or reserved) as due, so the job computes its schedule.
// Paged by key and resumable: the cursor lives in goldExpiryJob/seed.
const seedAccounts = async (database, { now, settings, job, maxPages, deadlineAt }) => {
  const key = settingsKey(settings);
  let seed = job.seed && job.seed.key === key ? { ...job.seed } : { key, cursor: '', done: false, marked: 0, startedAt: now };
  const jobRef = database.ref(GOLD_PATHS.expiryJob);
  let pages = 0;
  while (!seed.done && pages < maxPages && Date.now() < deadlineAt) {
    let pageQuery = database.ref(GOLD_PATHS.accounts).orderByKey();
    if (seed.cursor) pageQuery = pageQuery.startAfter(seed.cursor);
    const snapshot = await pageQuery.limitToFirst(GOLD_EXPIRY_SEED_PAGE).get();
    const updates = {};
    let count = 0;
    let last = seed.cursor;
    snapshot.forEach((child) => {
      count += 1;
      last = child.key;
      const account = child.val() || {};
      if (('pointsBalance' in account || account.customerId) && (Number(account.pointsBalance) > 0 || hasHolds(account))) {
        updates[`${child.key}/goldExpiryCheckAt`] = now;
      }
    });
    if (Object.keys(updates).length > 0) await database.ref(GOLD_PATHS.accounts).update(updates);
    seed = {
      ...seed,
      cursor: last || '',
      marked: (Number(seed.marked) || 0) + Object.keys(updates).length,
      done: count < GOLD_EXPIRY_SEED_PAGE,
      ...(count < GOLD_EXPIRY_SEED_PAGE ? { doneAt: now } : {}),
    };
    await jobRef.child('seed').set(seed);
    pages += 1;
  }
  return seed;
};

export const runGoldExpiry = async (
  database,
  { now = Date.now(), batchSize = 100, seedPages = 5, deadlineAt = Number.POSITIVE_INFINITY } = {}
) => {
  const settings = normalizeGoldInvoiceSettings((await database.ref(GOLD_PATHS.settings).get()).val());
  const jobRef = database.ref(GOLD_PATHS.expiryJob);
  const job = (await jobRef.get()).val() || {};
  const active = settings.expiry.enabled === true && settings.activationAt > 0 && now >= settings.activationAt;

  if (!active) {
    // Switching expiry off is remembered, so switching it on again never
    // takes the months that passed in between (see notBefore).
    if (job.enabledSince) await jobRef.update({ enabledSince: null, status: 'off', lastRunAt: now });
    return { status: 'off', processed: 0, expiredPoints: 0, warned: 0 };
  }

  const enabledSince = Number(job.enabledSince) || now;
  if (!job.enabledSince) await jobRef.update({ enabledSince });

  const seed = await seedAccounts(database, { now, settings, job, maxPages: seedPages, deadlineAt });

  const due = await database
    .ref(GOLD_PATHS.accounts)
    .orderByChild('goldExpiryCheckAt')
    .startAt(1)
    .endAt(now)
    .limitToFirst(batchSize)
    .get();
  const uids = [];
  due.forEach((child) => {
    uids.push(child.key);
  });

  const results = [];
  for (const uid of uids) {
    if (Date.now() >= deadlineAt) break;
    try {
      const outcome = await expireAccount(database, { uid, now, settings, notBefore: enabledSince });
      if (outcome) results.push(outcome);
    } catch (error) {
      console.error('gold-expiry account failed', uid, error?.message || error);
    }
  }

  const summary = {
    status: 'on',
    processed: results.length,
    due: uids.length,
    expiredPoints: results.reduce((sum, entry) => sum + entry.expiredPoints, 0),
    movements: results.reduce((sum, entry) => sum + entry.movements.length, 0),
    warned: results.filter((entry) => entry.warned).length,
    seedDone: Boolean(seed.done),
  };
  await jobRef.update({
    status: 'on',
    lastRunAt: now,
    lastProcessed: summary.processed,
    lastExpiredPoints: summary.expiredPoints,
    lastWarned: summary.warned,
    lastDue: summary.due,
  });
  return summary;
};
