// Which Netlify deploy these functions belong to. Netlify does not give
// functions its CONTEXT at runtime, so scripts/writeDeployContext.mjs writes
// this file again during each Netlify build. Empty outside Netlify.
export const DEPLOY_CONTEXT = '';
export const DEPLOY_PRIME_URL = '';
