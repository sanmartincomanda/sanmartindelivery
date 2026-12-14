// QA only. Replaces src/firebase.js in builds made with
// scripts/qa/vite.emulator.config.mjs: the app talks to the local Firebase
// emulators with a demo project, never to production.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase } from 'firebase/database';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

const app = initializeApp({
  apiKey: 'demo-key',
  authDomain: 'demo-comanda.firebaseapp.com',
  databaseURL: 'https://demo-comanda-default-rtdb.firebaseio.com',
  projectId: 'demo-comanda',
  storageBucket: 'demo-comanda.appspot.com',
  appId: '1:1:web:demo',
});

export const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
export const database = getDatabase(app);
connectDatabaseEmulator(database, '127.0.0.1', 19000);
export const storage = getStorage(app);
connectStorageEmulator(storage, '127.0.0.1', 19199);
