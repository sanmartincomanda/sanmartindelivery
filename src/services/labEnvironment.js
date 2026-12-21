// Laboratorio: a separate copy of the web app for testing BAC against
// Powertranz staging without touching the real store. A lab build sets
// VITE_LAB_FIREBASE_CONFIG to the web config (JSON) of a separate Firebase
// project. Without it, everything stays exactly on the real project.

const FIELDS = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
const REQUIRED = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId'];
const DATABASE_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)?\.(firebaseio\.com|firebasedatabase\.app)$/;

const labError = (message) => new Error(`Laboratorio: ${message}`);

// Returns the lab's Firebase config, or null when this is not a lab build.
// Anything doubtful stops the app instead of falling back to the real project.
// `production` is the real config; it lives only in src/firebase.js, which the
// QA builds replace, so they never even contain the real project's name.
export const readLabFirebaseConfig = (raw, production) => {
  const text = String(raw ?? '').trim();
  if (!text) return null;

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw labError('VITE_LAB_FIREBASE_CONFIG no es un JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw labError('VITE_LAB_FIREBASE_CONFIG debe ser el objeto de configuración web de Firebase.');
  }

  const config = {};
  for (const field of FIELDS) {
    const value = typeof parsed[field] === 'string' ? parsed[field].trim() : '';
    if (value) config[field] = value;
  }
  const missing = REQUIRED.filter((field) => !config[field]);
  if (missing.length) throw labError(`a VITE_LAB_FIREBASE_CONFIG le falta ${missing.join(', ')}.`);

  let databaseUrl;
  try {
    databaseUrl = new URL(config.databaseURL);
  } catch {
    throw labError('databaseURL no es una dirección.');
  }
  if (databaseUrl.protocol !== 'https:' || !DATABASE_HOST.test(databaseUrl.hostname)) {
    throw labError('databaseURL debe ser una Realtime Database de Firebase (https).');
  }

  const productionValues = Object.values(production || {}).filter(Boolean);
  if (!production?.projectId) throw labError('falta la configuración real para compararla.');
  const usesProduction = Object.values(config).some((value) =>
    productionValues.includes(value) || value.includes(production.projectId));
  if (usesProduction) throw labError('no puede usar el Firebase de la tienda real.');

  return Object.freeze(config);
};

const env = import.meta.env || {};

export const LAB_FIREBASE_CONFIG_RAW = env.VITE_LAB_FIREBASE_CONFIG;
// A lab build. src/firebase.js stops the app if its config is not valid.
export const IS_LAB = Boolean(String(LAB_FIREBASE_CONFIG_RAW ?? '').trim());

// Where the app calls its Netlify functions. An explicit VITE_*_API_ORIGIN
// still wins; otherwise the lab calls its own functions, never the real ones.
export const resolveFunctionOrigin = (configured, fallback, { lab = IS_LAB, location = globalThis.location } = {}) => {
  const explicit = String(configured || '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  if (lab) {
    if (!location?.origin) throw labError('no se sabe en qué dirección corre.');
    return location.origin;
  }
  return String(fallback).replace(/\/$/, '');
};
