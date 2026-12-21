// Laboratorio: any Netlify deploy that is not the real site (branch deploys,
// deploy previews) is a lab. A lab never touches the real Firebase, only uses
// Powertranz staging and never calls Poket, even if it inherited the real
// site's variables.
import { DEPLOY_CONTEXT, DEPLOY_PRIME_URL } from './deployContext.mjs';

export const PRODUCTION_FIREBASE_PROJECT = 'comanda-digital-ac1ec';

export const currentDeploy = () => ({ context: DEPLOY_CONTEXT, primeUrl: DEPLOY_PRIME_URL });

// Unknown (local runs, tests) behaves like today: only a known non-production
// Netlify context is a lab, so the real site can never lock itself out.
export const isLabDeploy = (deploy = currentDeploy()) =>
  Boolean(deploy?.context) && deploy.context !== 'production';

export const labError = (message) => {
  const error = new Error(`Laboratorio: ${message}`);
  error.statusCode = 503;
  error.code = 'LAB_GUARD';
  return error;
};

export const assertLabFirebase = ({ databaseURL = '', projectId = '' } = {}, deploy = currentDeploy()) => {
  if (!isLabDeploy(deploy)) return;
  const values = [String(databaseURL), String(projectId)];
  if (values.some((value) => value.includes(PRODUCTION_FIREBASE_PROJECT))) {
    throw labError('no puede usar el Firebase de la tienda real. Configurá FIREBASE_DATABASE_URL y FIREBASE_SERVICE_ACCOUNT_JSON del proyecto de pruebas.');
  }
  if (!String(projectId).trim()) throw labError('falta el proyecto de Firebase de pruebas.');
};

// The lab's own address, for BAC's response page and the way back.
export const labOrigin = (deploy = currentDeploy()) => (isLabDeploy(deploy) ? String(deploy.primeUrl || '') : '');
