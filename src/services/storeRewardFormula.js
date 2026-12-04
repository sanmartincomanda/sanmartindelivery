// Points formula shared by the storefront, the integrator and server functions.
// No Firebase imports: Netlify functions can load it without starting the
// browser Firebase client that storeRewards.js initializes.

export const DEFAULT_STORE_REWARD_SETTINGS = {
  enabled: true,
  programName: 'Miembro Gold San Martin Granada',
  pointsPerAmount: 1,
  amountPerPoint: 10,
  pointsExpirationMonths: 6,
  updatedAt: 0,
};

const roundMoney = (value) => Number(Number(value || 0).toFixed(2));
const roundPoints = (value) => Math.max(0, Math.trunc(Number(value || 0)));

const normalizeBool = (value, fallback = true) => {
  if (value === undefined || value === null) {
    return Boolean(fallback);
  }

  return value === true || value === 'true' || value === 1 || value === '1';
};

const normalizeRewardTimestamp = (value, fallback = 0) => {
  const numeric = Number(value ?? fallback ?? 0);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};

export const normalizeStoreRewardSettings = (settings = {}, fallback = {}) => {
  const source = settings || {};
  const backup = fallback || {};

  return {
    enabled: normalizeBool(source.enabled, backup.enabled ?? DEFAULT_STORE_REWARD_SETTINGS.enabled),
    programName:
      String(source.programName ?? backup.programName ?? DEFAULT_STORE_REWARD_SETTINGS.programName).trim() ||
      DEFAULT_STORE_REWARD_SETTINGS.programName,
    pointsPerAmount: Math.max(
      1,
      roundPoints(source.pointsPerAmount ?? backup.pointsPerAmount ?? DEFAULT_STORE_REWARD_SETTINGS.pointsPerAmount)
    ),
    amountPerPoint: Math.max(
      1,
      roundMoney(source.amountPerPoint ?? backup.amountPerPoint ?? DEFAULT_STORE_REWARD_SETTINGS.amountPerPoint)
    ),
    pointsExpirationMonths: Math.max(
      0,
      roundPoints(
        source.pointsExpirationMonths ??
          backup.pointsExpirationMonths ??
          DEFAULT_STORE_REWARD_SETTINGS.pointsExpirationMonths
      )
    ),
    updatedAt: normalizeRewardTimestamp(source.updatedAt, backup.updatedAt),
  };
};

export const calculateEarnedRewardPoints = (amount, settings = DEFAULT_STORE_REWARD_SETTINGS) => {
  const normalizedSettings = normalizeStoreRewardSettings(settings);
  const safeAmount = Math.max(0, roundMoney(amount));
  if (safeAmount <= 0) {
    return 0;
  }

  return Math.max(
    0,
    Math.floor((safeAmount / normalizedSettings.amountPerPoint) * normalizedSettings.pointsPerAmount)
  );
};
