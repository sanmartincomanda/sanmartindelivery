// Receives the browser's Content Security Policy reports (report-only for now)
// and writes a short, anonymous line per new report to the function log. See
// _shared/cspReport.mjs for what is kept. It always answers 204 to a POST, so a
// bad report never shows an error on a customer's page.
import { createCspReportRecorder } from './_shared/cspReport.mjs';

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
};

const record = createCspReportRecorder();

const header = (headers = {}, name) => {
  const wanted = name.toLowerCase();
  const found = Object.keys(headers || {}).find((key) => key.toLowerCase() === wanted);
  return found ? String(headers[found] || '') : '';
};

export const handler = async (event = {}) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: HEADERS };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: { ...HEADERS, Allow: 'POST, OPTIONS' } };
  try {
    record({
      body: event.body,
      isBase64Encoded: Boolean(event.isBase64Encoded),
      contentType: header(event.headers, 'content-type'),
      userAgent: header(event.headers, 'user-agent'),
    });
  } catch (error) {
    console.error('csp-report: could not read a report', error?.name || '');
  }
  return { statusCode: 204, headers: HEADERS };
};
