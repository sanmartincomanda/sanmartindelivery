/*
 * Delivery Manager › Pagos con tarjeta: Firebase reads and writes of an
 * administrator. Every read is bounded:
 *   storePaymentSettings/bac        one small node
 *   storePayments/bac by status     verifying, needs_review (at most
 *                                   BAC_REVIEW_LIMIT each) and authorized (at
 *                                   most BAC_ACTIVE_LIMIT, to see flags)
 *   storeUsers by email/telefono/codigo  equalTo, at most 3, when searching
 *   storeUsers/{uid}/nombre|email|codigo three values per test account
 * Never card data (there is none) or whole customer accounts. The only write
 * is storePaymentSettings/bac; the rule checks each field. Charges, releases
 * and refunds go through the bac-payment function from Comanda.
 */
import { equalTo, get, limitToFirst, onValue, orderByChild, query, ref, serverTimestamp, set } from 'firebase/database';
import { auth, database } from '../../../firebase.js';
import {
  BAC_ACTIVE_LIMIT,
  BAC_REVIEW_LIMIT,
  BAC_SETTINGS_PATH,
  buildBacSettingsWrite,
  customerFromRecord,
} from './bacAdminModel.js';

const listen = (target, onData, onError) =>
  onValue(target, (snapshot) => onData(snapshot.val()), (error) => onError?.(error));

export const subscribeBacSettings = (onData, onError) => listen(ref(database, BAC_SETTINGS_PATH), onData, onError);

export const subscribeBacPaymentsByStatus = (status, onData, onError) =>
  listen(
    query(
      ref(database, 'storePayments/bac'),
      orderByChild('status'),
      equalTo(status),
      limitToFirst(status === 'authorized' ? BAC_ACTIVE_LIMIT : BAC_REVIEW_LIMIT)
    ),
    onData,
    onError
  );

export const saveBacSettings = async (raw, changes) => {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Iniciá sesión de nuevo para guardar.');
  await set(ref(database, BAC_SETTINGS_PATH), buildBacSettingsWrite(raw, changes, { uid, now: serverTimestamp() }));
};

// Finds a customer account by email, phone or customer code.
export const findStoreCustomers = async (search) => {
  const values = search.variants || [search.value];
  const found = new Map();
  for (const value of values) {
    // eslint-disable-next-line no-await-in-loop
    const snapshot = await get(query(ref(database, 'storeUsers'), orderByChild(search.field), equalTo(value), limitToFirst(3)));
    Object.entries(snapshot.val() || {}).forEach(([key, record]) => {
      const customer = customerFromRecord(key, record);
      if (customer.uid) found.set(customer.uid, customer);
    });
  }
  return [...found.values()];
};

// Name, email and code of each test account: three small values each.
export const fetchTesterProfiles = async (uids = []) => {
  const entries = await Promise.all(uids.map(async (uid) => {
    const [nombre, email, codigo] = await Promise.all(
      ['nombre', 'email', 'codigo'].map((field) => get(ref(database, `storeUsers/${uid}/${field}`)).then((snap) => snap.val(), () => null))
    );
    return [uid, customerFromRecord(uid, { authUid: uid, nombre, email, codigo })];
  }));
  return Object.fromEntries(entries);
};
