// Netlify build only (netlify.toml runs it before the web build): records the
// deploy context so functions know when they are not the real site. See
// netlify/functions/_shared/labGuard.mjs.
import { writeFile } from 'node:fs/promises';

export const renderDeployContext = ({ context = '', primeUrl = '' } = {}) => {
  const cleanContext = /^[a-z0-9-]+$/i.test(String(context)) ? String(context) : '';
  let cleanUrl = '';
  try {
    const url = new URL(String(primeUrl));
    if (url.protocol === 'https:') cleanUrl = url.origin;
  } catch {
    cleanUrl = '';
  }
  return [
    '// Written by scripts/writeDeployContext.mjs during the Netlify build.',
    `export const DEPLOY_CONTEXT = ${JSON.stringify(cleanContext)};`,
    `export const DEPLOY_PRIME_URL = ${JSON.stringify(cleanUrl)};`,
    '',
  ].join('\n');
};

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.NETLIFY !== 'true') {
    console.log('Deploy context: not a Netlify build, nothing written.');
  } else {
    const body = renderDeployContext({ context: process.env.CONTEXT, primeUrl: process.env.DEPLOY_PRIME_URL });
    await writeFile(new URL('../netlify/functions/_shared/deployContext.mjs', import.meta.url), body);
    console.log(`Deploy context: ${process.env.CONTEXT || '(none)'}`);
  }
}
