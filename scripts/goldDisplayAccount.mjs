// Puntos Gold: creates the account of one till's display (role gold_display).
//
// EMULATOR ONLY for now. It refuses to run unless both Firebase emulators are
// set, so it can never touch production. Creating real till accounts needs the
// owner's authorization and will be done from Delivery Manager or with this
// script pointed at production on purpose (a separate, reviewed change).
//
//   firebase emulators:exec --only auth,database --project demo-comanda \
//     --config firebase.gold-caja-test.json \
//     "node scripts/goldDisplayAccount.mjs --username granada-caja3 --display granada_caja3"
//
// The password is read from GOLD_DISPLAY_PASSWORD (never from the command line,
// so it does not stay in the shell history). The till signs in on
// admintv.sanmartinsr.com/caja/ with that username and password.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { pathToFileURL } from 'node:url';

export const GOLD_DISPLAY_ROLE = 'gold_display';
const AUTH_DOMAIN = 'auth.sanmartinsr.local';
const DISPLAY_ID = /^[a-z0-9_-]{1,64}$/;
const USERNAME = /^[a-z0-9._-]{3,40}$/;

// Same address src/services/authRoles.js builds with scope 'caja'.
export const displayEmail = (username) => `${String(username).trim().toLowerCase()}@caja.${AUTH_DOMAIN}`;

export function assertEmulators(env = process.env) {
  const local = /^(127\.0\.0\.1|localhost):\d+$/;
  if (!local.test(env.FIREBASE_AUTH_EMULATOR_HOST || '') || !local.test(env.FIREBASE_DATABASE_EMULATOR_HOST || '')) {
    throw new Error('Solo con los emuladores de Firebase (FIREBASE_AUTH_EMULATOR_HOST y FIREBASE_DATABASE_EMULATOR_HOST).');
  }
}

export async function createGoldDisplayAccount({ auth, db, username, password, displayId, label = '' }) {
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanDisplay = String(displayId || '').trim().toLowerCase();
  if (!USERNAME.test(cleanUsername)) throw new Error('Usuario inválido: 3 a 40 letras, números, punto, guion o guion bajo.');
  if (!DISPLAY_ID.test(cleanDisplay)) throw new Error('displayId inválido, por ejemplo granada_caja3.');
  if (String(password || '').length < 10) throw new Error('La contraseña de la caja debe tener al menos 10 caracteres.');

  const email = displayEmail(cleanUsername);
  let user;
  try {
    user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { password, disabled: false });
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    user = await auth.createUser({ email, password, displayName: label || `Puntos Gold ${cleanDisplay}` });
  }
  // Only the role and the till: no branch permissions, no other app.
  await db.ref(`userRoles/${user.uid}`).set({
    role: GOLD_DISPLAY_ROLE,
    displayId: cleanDisplay,
    username: cleanUsername,
    updatedAt: Date.now(),
  });
  return { uid: user.uid, email, displayId: cleanDisplay };
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] || '').href;
if (isMain) {
  const args = process.argv.slice(2);
  const value = (name) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : '';
  };
  assertEmulators();
  const app = initializeApp({ projectId: 'demo-comanda', databaseURL: 'https://demo-comanda-default-rtdb.firebaseio.com' });
  const result = await createGoldDisplayAccount({
    auth: getAuth(app),
    db: getDatabase(app),
    username: value('username'),
    password: process.env.GOLD_DISPLAY_PASSWORD,
    displayId: value('display'),
    label: value('label'),
  });
  console.log(`Cuenta de pantalla lista en el emulador: ${result.email} -> ${result.displayId}`);
  process.exit(0);
}
