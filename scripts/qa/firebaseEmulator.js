// QA only. Replaces src/firebase.js in builds made with
// scripts/qa/vite.emulator.config.mjs: the app talks to the local Firebase
// emulators with a demo project, never to production. Ports can be moved at
// build time (VITE_QA_*_PORT, and a demo-* VITE_QA_PROJECT_ID) so two QA
// suites never share an emulator.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase } from 'firebase/database';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

const projectId = /^demo-[a-z0-9-]+$/.test(String(import.meta.env.VITE_QA_PROJECT_ID || ''))
  ? import.meta.env.VITE_QA_PROJECT_ID
  : 'demo-comanda';

const app = initializeApp({
  apiKey: 'demo-key',
  authDomain: `${projectId}.firebaseapp.com`,
  databaseURL: `https://${projectId}-default-rtdb.firebaseio.com`,
  projectId,
  storageBucket: `${projectId}.appspot.com`,
  appId: '1:1:web:demo',
});

const port = (value, fallback) => Number(value) || fallback;

export const auth = getAuth(app);
connectAuthEmulator(auth, `http://127.0.0.1:${port(import.meta.env.VITE_QA_AUTH_PORT, 19099)}`, { disableWarnings: true });
export const database = getDatabase(app);
connectDatabaseEmulator(database, '127.0.0.1', port(import.meta.env.VITE_QA_DATABASE_PORT, 19000));
export const storage = getStorage(app);
connectStorageEmulator(storage, '127.0.0.1', port(import.meta.env.VITE_QA_STORAGE_PORT, 19199));
