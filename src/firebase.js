import { initializeApp } from "firebase/app";
import { getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence } from "firebase/auth";
import { Capacitor } from '@capacitor/core';
import { initializeRuntimeAuth } from './services/firebaseAuthRuntime.js';
import { getDatabase } from "firebase/database";
import { getStorage } from "firebase/storage";
import { LAB_FIREBASE_CONFIG_RAW, readLabFirebaseConfig } from './services/labEnvironment.js';

const PRODUCTION_FIREBASE_CONFIG = {
  apiKey: "AIzaSyA6LKWFpuIUH4g6owCzIbMbqOzNwV_UIro",
  authDomain: "comanda-digital-ac1ec.firebaseapp.com",
  databaseURL: "https://comanda-digital-ac1ec-default-rtdb.firebaseio.com",
  projectId: "comanda-digital-ac1ec",
  storageBucket: "comanda-digital-ac1ec.firebasestorage.app",
  messagingSenderId: "41323183250",
  appId: "1:41323183250:web:aa1d7ea9cbbc353a917a4b",
};

// The real project, or in a lab build the lab's (services/labEnvironment.js).
const firebaseConfig = readLabFirebaseConfig(LAB_FIREBASE_CONFIG_RAW, PRODUCTION_FIREBASE_CONFIG) || PRODUCTION_FIREBASE_CONFIG;

const app = initializeApp(firebaseConfig);
export const auth = initializeRuntimeAuth(app, Capacitor, {
  getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
});
export const database = getDatabase(app);
export const storage = getStorage(app);
