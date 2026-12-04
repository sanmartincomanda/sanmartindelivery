import { get, ref, set, update } from 'firebase/database';
import { database } from '../firebase';
import { hashStorePassword } from './storeUsers';

export const DRIVERS_PATH = 'deliveryDrivers';

export const DEFAULT_DRIVERS = [
  { code: 'E-001', name: 'JORDIN', phone: '', branchId: 'granada', active: true, sortOrder: 10 },
  { code: 'E-002', name: 'NOEL', phone: '', branchId: 'granada', active: true, sortOrder: 20 },
  { code: 'E-003', name: 'CARLOS MORA', phone: '', branchId: 'granada', active: true, sortOrder: 30 },
  { code: 'E-004', name: 'CHIMI', publicName: 'Noel Hernandez', phone: '', branchId: 'granada', active: true, sortOrder: 40 },
];

const normalizeDriverLoginToken = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const cleanDriverCode = (value) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

const resolveDriverIdentity = (driver = {}, fallback = {}) => {
  const source = driver || {};
  const backup = fallback || {};
  const code = cleanDriverCode(source.code ?? backup.code);
  const name = String(source.name ?? backup.name ?? '').trim().toUpperCase();
  const publicName = String(source.publicName ?? backup.publicName ?? source.name ?? backup.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const nameParts = name.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || code || 'driver';
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : firstName;

  return {
    code,
    name,
    publicName,
    firstName,
    lastName,
  };
};

export const normalizeDriverCode = cleanDriverCode;

export const getDriverKey = (code) => cleanDriverCode(code).replace(/[.#$/[\]]/g, '_');

export const getDriverCodeSuffix = (code = '') => {
  const match = String(code || '').match(/(\d{1,})$/);
  return String(match?.[1] || '').padStart(3, '0').slice(-3);
};

export const getDriverLoginUsername = (driver = {}) => {
  const identity = resolveDriverIdentity(driver);
  return (
    normalizeDriverLoginToken(driver?.loginUsername) ||
    `${normalizeDriverLoginToken(identity.firstName) || 'driver'}${getDriverCodeSuffix(identity.code)}`
  );
};

// Initial Driver passwords are random and shown once. They used to be derived
// from the driver's name and code, which anyone reading the code could rebuild.
const DRIVER_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export const generateDriverPassword = (length = 10) => {
  const values = new Uint32Array(length);
  globalThis.crypto.getRandomValues(values);
  return Array.from(values, (value) => DRIVER_PASSWORD_ALPHABET[value % DRIVER_PASSWORD_ALPHABET.length]).join('');
};

export const getDriverPublicName = (driver = {}) => {
  const identity = resolveDriverIdentity(driver);
  return String(identity.publicName || identity.name || '').trim();
};

export const findDriverByLoginIdentifier = (identifier, drivers = []) => {
  const rawIdentifier = String(identifier || '').trim();
  if (!rawIdentifier) {
    return null;
  }

  const normalizedCode = normalizeDriverCode(rawIdentifier);
  const normalizedLogin = normalizeDriverLoginToken(rawIdentifier);

  return (
    drivers.find((driver) => driver?.code === normalizedCode) ||
    drivers.find((driver) => getDriverLoginUsername(driver) === normalizedLogin) ||
    null
  );
};

export const normalizeDriver = (driver = {}, fallback = {}) => {
  const source = driver || {};
  const backup = fallback || {};
  const identity = resolveDriverIdentity(source, backup);
  const savedLoginUsername = String(source.loginUsername ?? backup.loginUsername ?? '').trim().toLowerCase();
  const loginUsername =
    identity.code === 'E-005' &&
    normalizeDriverLoginToken(identity.firstName) === 'michael' &&
    savedLoginUsername === 'harvey005'
      ? 'michael005'
      : savedLoginUsername ||
        `${normalizeDriverLoginToken(identity.firstName) || 'driver'}${getDriverCodeSuffix(identity.code)}`;

  return {
    code: identity.code,
    name: identity.name,
    publicName: identity.publicName,
    phone: String(source.phone ?? backup.phone ?? '').trim(),
    branchId: String(source.branchId ?? source.storeBranchId ?? backup.branchId ?? backup.storeBranchId ?? 'granada')
      .trim()
      .toLowerCase() || 'granada',
    storeBranchId: String(source.storeBranchId ?? source.branchId ?? backup.storeBranchId ?? backup.branchId ?? 'granada')
      .trim()
      .toLowerCase() || 'granada',
    serviceArea: source.serviceArea === 'all' || backup.serviceArea === 'all' ? 'all' : 'branch',
    active: source.active ?? backup.active ?? true,
    sortOrder: Number(source.sortOrder ?? backup.sortOrder ?? 999),
    loginUsername,
    authUid: String(source.authUid ?? backup.authUid ?? '').trim(),
    passwordHash: String(source.passwordHash ?? backup.passwordHash ?? '').trim(),
    createdAt: Number(source.createdAt ?? backup.createdAt ?? Date.now()),
    updatedAt: Number(source.updatedAt ?? backup.updatedAt ?? Date.now()),
  };
};

export const mergeDrivers = (remoteDrivers = {}) => {
  const byCode = new Map();

  DEFAULT_DRIVERS.forEach((driver) => {
    const normalized = normalizeDriver(driver);
    byCode.set(normalized.code, normalized);
  });

  Object.values(remoteDrivers || {}).filter(Boolean).forEach((driver) => {
    const normalized = normalizeDriver(driver, byCode.get(cleanDriverCode(driver?.code)));
    if (normalized.code) {
      byCode.set(normalized.code, normalized);
    }
  });

  return Array.from(byCode.values()).sort(
    (left, right) =>
      Number(left.sortOrder || 0) - Number(right.sortOrder || 0) ||
      String(left.code || '').localeCompare(String(right.code || ''))
  );
};

export async function saveDriver(driver) {
  const now = Date.now();
  const source = driver || {};
  const normalized = normalizeDriver({
    ...source,
    updatedAt: now,
    createdAt: source.createdAt || now,
  });

  if (!normalized.code || !normalized.name) {
    throw new Error('Entregador incompleto');
  }

  const record = { ...normalized };
  record.storeBranchId = normalized.branchId;
  const password = String(source.password || '').trim();
  if (password) {
    record.passwordHash = await hashStorePassword(normalized.code, password);
    record.passwordUpdatedAt = now;
  }

  delete record.password;
  await set(ref(database, `${DRIVERS_PATH}/${getDriverKey(normalized.code)}`), record);
  return record;
}

export async function updateDriver(code, patch) {
  const driverKey = getDriverKey(code);
  if (!driverKey) {
    throw new Error('Codigo invalido');
  }

  const payload = {
    ...patch,
    code: normalizeDriverCode(code),
    updatedAt: Date.now(),
  };

  if (payload.password) {
    payload.passwordHash = await hashStorePassword(normalizeDriverCode(code), payload.password);
    payload.passwordUpdatedAt = Date.now();
    delete payload.password;
  }

  await update(ref(database, `${DRIVERS_PATH}/${driverKey}`), payload);
}

export async function fetchDriverByCode(code) {
  const driverKey = getDriverKey(code);
  if (!driverKey) {
    return null;
  }

  const snapshot = await get(ref(database, `${DRIVERS_PATH}/${driverKey}`));
  const fallbackDriver = DEFAULT_DRIVERS.find((driver) => driver.code === cleanDriverCode(code));
  return snapshot.exists() ? normalizeDriver(snapshot.val(), fallbackDriver) : fallbackDriver ? normalizeDriver(fallbackDriver) : null;
}

export async function fetchDrivers() {
  const snapshot = await get(ref(database, DRIVERS_PATH));
  return mergeDrivers(snapshot.val());
}

export async function seedDefaultDriversIfEmpty() {
  const snapshot = await get(ref(database, DRIVERS_PATH));
  if (snapshot.exists()) {
    return false;
  }

  const updates = {};
  DEFAULT_DRIVERS.forEach((driver) => {
    updates[getDriverKey(driver.code)] = normalizeDriver(driver);
  });

  await set(ref(database, DRIVERS_PATH), updates);
  return true;
}

export async function loginDriver({ code, password }, drivers = []) {
  const cleanCode = normalizeDriverCode(code);
  const cleanPassword = String(password || '').trim();
  const driver = drivers.find((item) => item?.code === cleanCode);

  if (!driver || driver.active === false || !cleanPassword) {
    throw new Error('Credenciales invalidas');
  }

  if (!driver.passwordHash) {
    throw new Error('Credenciales invalidas');
  }

  const expectedHash = driver.passwordHash;
  const passwordHash = await hashStorePassword(cleanCode, cleanPassword);
  if (passwordHash !== expectedHash) {
    throw new Error('Credenciales invalidas');
  }

  await update(ref(database, `${DRIVERS_PATH}/${getDriverKey(cleanCode)}`), {
    lastLoginAt: Date.now(),
  }).catch(() => {});

  const { passwordHash: _passwordHash, ...safeDriver } = driver;
  return safeDriver;
}
