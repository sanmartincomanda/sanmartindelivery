// Rules for the legacy storefront project (tiendavirtual-2ced1). Emulators only:
//   firebase emulators:exec --only firestore,storage --project demo-storefront \
//     --config firebase.security-storefront-test.json "npm run test:storefront-rules"
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, terminate } from 'firebase/firestore';
import { connectStorageEmulator, getStorage, ref, uploadString } from 'firebase/storage';

const projectId = 'demo-storefront';
const app = initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` }, 'storefront-anonymous');
const signedApp = initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` }, 'storefront-signed');
const firestore = getFirestore(app);
const signedFirestore = getFirestore(signedApp);
connectFirestoreEmulator(firestore, '127.0.0.1', 18080);
connectFirestoreEmulator(signedFirestore, '127.0.0.1', 18080, { mockUserToken: { sub: 'someone', user_id: 'someone' } });
const storage = getStorage(app);
const signedStorage = getStorage(signedApp);
connectStorageEmulator(storage, '127.0.0.1', 19199);
connectStorageEmulator(signedStorage, '127.0.0.1', 19199, { mockUserToken: { sub: 'someone', user_id: 'someone' } });

let checks = 0;
const deny = async (label, promise) => {
  await assert.rejects(promise, /permission|unauthorized/i, `Expected deny: ${label}`);
  checks += 1;
};
const allow = async (label, promise) => {
  try { await promise; } catch (error) { throw new Error(`Expected allow: ${label}\n${error.message}`); }
  checks += 1;
};

const png = 'data:image/png;base64,iVBORw0KGRgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
try {
  for (const collection of ['storeCatalog', 'storeCategories', 'storeCoupons', 'storePromotions', 'storeMeta', 'other']) {
    await deny(`anonymous writes ${collection}`, setDoc(doc(firestore, collection, 'x'), { price: 1 }));
    await deny(`signed-in user writes ${collection}`, setDoc(doc(signedFirestore, collection, 'x'), { price: 1 }));
  }
  await allow('anyone reads the catalog', getDoc(doc(firestore, 'storeCatalog', 'x')));
  await deny('anyone reads coupons', getDoc(doc(firestore, 'storeCoupons', 'x')));
  await deny('anonymous uploads to store', uploadString(ref(storage, 'store/catalog/a.png'), png, 'data_url'));
  await deny('signed-in user uploads to storefront', uploadString(ref(signedStorage, 'storefront/a.png'), png, 'data_url'));
  console.log(`OK storefront rules: ${checks} checks`);
} finally {
  await Promise.all([terminate(firestore), terminate(signedFirestore)]);
  await Promise.all([deleteApp(app), deleteApp(signedApp)]);
}
