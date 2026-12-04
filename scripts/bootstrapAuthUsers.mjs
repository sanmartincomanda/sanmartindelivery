import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { randomInt } from 'node:crypto';

// Passwords come only from environment variables. Existing accounts keep their
// current password when a variable is empty; new accounts get a random one that
// is printed once. Nothing here falls back to a password written in the code.
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generatePassword = (length = 14) =>
  Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('');

const DATABASE_URL =
  process.env.FIREBASE_DATABASE_URL ||
  'https://comanda-digital-ac1ec-default-rtdb.firebaseio.com';

const AUTH_DOMAIN = 'auth.sanmartinsr.local';

const sanitizeEmailToken = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]/g, '');

const buildInternalEmail = (username, scope = 'internal') => {
  const cleanUsername = sanitizeEmailToken(username);
  const cleanScope = sanitizeEmailToken(scope) || 'internal';
  return `${cleanUsername || 'usuario'}@${cleanScope}.${AUTH_DOMAIN}`;
};

const resolveAuthPassword = (password) => {
  const rawPassword = String(password || '');
  return rawPassword.length < 6 ? `${rawPassword}26` : rawPassword;
};

const buildDriverEmail = (driverIdentifier) => buildInternalEmail(driverIdentifier, 'drivers');

const normalizeDriverLoginToken = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const normalizeDriverCode = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

const getDriverKey = (code) => normalizeDriverCode(code).replace(/[.#$/[\]]/g, '_');

const getDriverCodeSuffix = (code = '') => {
  const match = String(code || '').match(/(\d{1,})$/);
  return String(match?.[1] || '').padStart(3, '0').slice(-3);
};

const normalizeDriverRecord = (driver = {}, fallback = {}) => {
  const source = driver || {};
  const backup = fallback || {};
  const code = normalizeDriverCode(source.code ?? backup.code);
  const name = String(source.name ?? backup.name ?? '').trim().toUpperCase();
  const publicName = String(source.publicName ?? backup.publicName ?? source.name ?? backup.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const nameParts = name.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || code || 'driver';
  const savedLoginUsername = String(source.loginUsername ?? backup.loginUsername ?? '').trim().toLowerCase();
  const loginUsername =
    code === 'E-005' && normalizeDriverLoginToken(firstName) === 'michael' && savedLoginUsername === 'harvey005'
      ? 'michael005'
      : savedLoginUsername || `${normalizeDriverLoginToken(firstName) || 'driver'}${getDriverCodeSuffix(code)}`;

  return {
    ...backup,
    ...source,
    code,
    name,
    publicName,
    phone: String(source.phone ?? backup.phone ?? '').trim(),
    branchId: String(source.branchId ?? source.storeBranchId ?? backup.branchId ?? backup.storeBranchId ?? 'granada')
      .trim()
      .toLowerCase() || 'granada',
    active: source.active ?? backup.active ?? true,
    sortOrder: Number(source.sortOrder ?? backup.sortOrder ?? 999),
    loginUsername,
    authUid: String(source.authUid ?? backup.authUid ?? '').trim(),
  };
};

const mergeDrivers = (remoteDrivers = {}) => {
  const byCode = new Map();

  DEFAULT_DRIVERS.forEach((driver) => {
    const normalized = normalizeDriverRecord(driver);
    byCode.set(normalized.code, normalized);
  });

  Object.values(remoteDrivers || {})
    .filter(Boolean)
    .forEach((driver) => {
      const normalized = normalizeDriverRecord(driver, byCode.get(normalizeDriverCode(driver?.code)));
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

const DEFAULT_DRIVERS = [
  { code: 'E-001', name: 'JORDIN', phone: '', branchId: 'granada', active: true, sortOrder: 10 },
  { code: 'E-002', name: 'NOEL', phone: '', branchId: 'granada', active: true, sortOrder: 20 },
  { code: 'E-003', name: 'CARLOS MORA', phone: '', branchId: 'granada', active: true, sortOrder: 30 },
  { code: 'E-004', name: 'CHIMI', publicName: 'Noel Hernandez', phone: '', branchId: 'granada', active: true, sortOrder: 40 },
];

const INTERNAL_USERS = [
  {
    username: process.env.OPERATOR_USER || 'delivery',
    password: process.env.OPERATOR_PASSWORD || '',
    scope: 'admin',
    role: 'operator',
    branchId: 'granada',
    branchName: 'Carnes San Martin Granada',
    displayName: 'Delivery Operativo',
  },
  {
    username: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASSWORD || '',
    scope: 'admin',
    role: 'admin',
    displayName: 'Administrador',
  },
  {
    username: process.env.NINDIRI_ADMIN_USER || 'adminNi',
    password: process.env.NINDIRI_ADMIN_PASSWORD || '',
    scope: 'admin',
    role: 'branch_admin',
    branchId: 'nindiri',
    branchName: 'Carnes San Martin Nindiri',
    displayName: 'Administrador Nindiri',
  },
  {
    username: process.env.MASAYA_ADMIN_USER || 'adminMY',
    password: process.env.MASAYA_ADMIN_PASSWORD || '',
    scope: 'admin',
    role: 'branch_admin',
    branchId: 'masaya',
    branchName: 'Carnes San Martin Masaya',
    displayName: 'Administrador Masaya',
  },
  {
    username: process.env.KITCHEN_USER || 'cocina',
    password: process.env.KITCHEN_PASSWORD || '',
    scope: 'kitchen',
    role: 'kitchen',
    branchId: 'granada',
    branchName: 'Carnes San Martin Granada',
    displayName: 'Cocina',
  },
];

if (!getApps().length) {
  initializeApp({
    credential: applicationDefault(),
    databaseURL: DATABASE_URL,
  });
}

const auth = getAuth();
const db = getDatabase();

async function upsertAuthUser({ email, password, displayName }) {
  try {
    const existing = await auth.getUserByEmail(email);
    return auth.updateUser(existing.uid, {
      ...(password ? { password } : {}),
      displayName,
      disabled: false,
    });
  } catch (error) {
    if (error.code !== 'auth/user-not-found') {
      throw error;
    }

    const initialPassword = password || generatePassword();
    const created = await auth.createUser({
      email,
      password: initialPassword,
      displayName,
      emailVerified: true,
      disabled: false,
    });
    if (!password) {
      console.log(`Clave inicial de ${email}: ${initialPassword} (anotala; no se vuelve a mostrar)`);
    }
    return created;
  }
}

async function resolveDriverAuthUser(driver, email) {
  if (driver.authUid) {
    try {
      return await auth.getUser(driver.authUid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') {
        throw error;
      }
    }
  }

  try {
    return await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') {
      throw error;
    }
  }

  const legacyEmail = buildDriverEmail(driver.code);
  if (legacyEmail !== email) {
    try {
      return await auth.getUserByEmail(legacyEmail);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') {
        throw error;
      }
    }
  }

  return null;
}

async function writeRole(uid, payload) {
  await db.ref(`userRoles/${uid}`).set({
    ...payload,
    updatedAt: Date.now(),
  });
}

async function seedInternalUsers() {
  for (const user of INTERNAL_USERS) {
    const email = buildInternalEmail(user.username, user.scope);
    const authUser = await upsertAuthUser({
      email,
      password: user.password ? resolveAuthPassword(user.password) : '',
      displayName: user.displayName,
    });

    await writeRole(authUser.uid, {
      role: user.role,
      username: user.username,
      scope: user.scope,
      email,
      displayName: user.displayName,
      ...(user.branchId ? { branchId: user.branchId, storeBranchId: user.branchId } : {}),
      ...(user.branchName ? { branchName: user.branchName } : {}),
    });

    console.log(`OK ${user.role}: ${email}`);
  }
}

async function seedDrivers() {
  const snapshot = await db.ref('deliveryDrivers').get();
  const drivers = mergeDrivers(snapshot.val());

  for (const driverRecord of drivers) {
    const driver = normalizeDriverRecord(driverRecord);
    const code = driver.code;
    const email = buildDriverEmail(driver.loginUsername);
    const configuredPassword = process.env[`DRIVER_${code.replace(/[^A-Z0-9]/g, '_')}_PASSWORD`] || '';
    const existingAuthUser = await resolveDriverAuthUser(driver, email);
    const authUser = existingAuthUser
      ? await auth.updateUser(existingAuthUser.uid, {
          email,
          ...(configuredPassword ? { password: resolveAuthPassword(configuredPassword) } : {}),
          displayName: driver.name,
          disabled: driver.active === false,
        })
      : await upsertAuthUser({
          email,
          password: configuredPassword ? resolveAuthPassword(configuredPassword) : '',
          displayName: driver.name,
        });

    await writeRole(authUser.uid, {
      role: 'driver',
      driverCode: code,
      driverUsername: driver.loginUsername,
      email,
      displayName: driver.name,
      branchId: driver.branchId,
      storeBranchId: driver.branchId,
    });

    await db.ref(`deliveryDrivers/${getDriverKey(code)}`).update({
      ...driver,
      code,
      loginUsername: driver.loginUsername,
      branchId: driver.branchId,
      storeBranchId: driver.branchId,
      authUid: authUser.uid,
      updatedAt: Date.now(),
    });

    console.log(`OK driver ${code}: ${driver.loginUsername}`);
  }
}

async function main() {
  await seedInternalUsers();
  await seedDrivers();
  console.log('Usuarios Auth y roles listos.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    db.goOffline();
    process.exit(process.exitCode || 0);
  });
