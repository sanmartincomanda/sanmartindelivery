// Rotates the passwords of internal accounts (admin, branch admins, operator,
// kitchen, drivers). Customers are never touched.
//
// Run it on a trusted computer with Firebase Admin credentials
// (GOOGLE_APPLICATION_CREDENTIALS or `gcloud auth application-default login`):
//
//   node scripts/rotateInternalPasswords.mjs                 # list only, changes nothing
//   node scripts/rotateInternalPasswords.mjs --apply         # rotate every internal account
//   node scripts/rotateInternalPasswords.mjs --apply --only=cocina@kitchen.auth.sanmartinsr.local
//   node scripts/rotateInternalPasswords.mjs --apply --skip=admin@admin.auth.sanmartinsr.local
//
// New passwords are printed once and are not saved anywhere. Every rotated
// account is signed out of all devices.
import { randomInt } from 'node:crypto';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

const DATABASE_URL =
  process.env.FIREBASE_DATABASE_URL || 'https://comanda-digital-ac1ec-default-rtdb.firebaseio.com';
const INTERNAL_DOMAIN = '.auth.sanmartinsr.local';
const CUSTOMER_DOMAIN = '@clientes.auth.sanmartinsr.local';
const STAFF_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DRIVER_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const listArgument = (name) =>
  new Set(
    args
      .filter((value) => value.startsWith(`--${name}=`))
      .flatMap((value) => value.slice(name.length + 3).split(','))
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  );
const only = listArgument('only');
const skip = listArgument('skip');

const generatePassword = (alphabet, length) =>
  Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');

const isInternalEmail = (email = '') => {
  const value = String(email || '').toLowerCase();
  return value.endsWith(INTERNAL_DOMAIN) && !value.endsWith(CUSTOMER_DOMAIN);
};

async function listInternalUsers(auth) {
  const users = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users.filter((user) => isInternalEmail(user.email)));
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  if (!getApps().length) {
    initializeApp({ credential: applicationDefault(), databaseURL: DATABASE_URL });
  }
  const auth = getAuth();
  const database = getDatabase();

  const users = (await listInternalUsers(auth))
    .filter((user) => !only.size || only.has(user.email.toLowerCase()))
    .filter((user) => !skip.has(user.email.toLowerCase()));

  if (!users.length) {
    console.log('No hay cuentas internas que coincidan.');
    return;
  }

  const rows = [];
  for (const user of users) {
    const roleRecord = (await database.ref(`userRoles/${user.uid}`).get()).val() || {};
    const role = String(roleRecord.role || 'sin rol');
    const username = user.email.split('@')[0];
    const row = { email: user.email, usuario: username, rol: role, deshabilitada: user.disabled ? 'sí' : 'no' };

    if (apply) {
      const isDriver = role === 'driver' || user.email.toLowerCase().includes('@drivers.');
      const password = isDriver ? generatePassword(DRIVER_ALPHABET, 10) : generatePassword(STAFF_ALPHABET, 14);
      await auth.updateUser(user.uid, { password });
      await auth.revokeRefreshTokens(user.uid);
      row.claveNueva = password;
    }
    rows.push(row);
  }

  console.table(rows);
  if (apply) {
    console.log(`${rows.length} cuentas rotadas y desconectadas. Entregá cada clave en persona; no se vuelve a mostrar.`);
    console.log('Si una de estas cuentas la usa un script de SICAR, actualizá SICAR_FIREBASE_PASSWORD en esa computadora.');
  } else {
    console.log(`${rows.length} cuentas internas. Nada cambió: agregá --apply para rotar las claves.`);
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
