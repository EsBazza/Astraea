// Run an /api handler against a fake upstream. (These tests live outside api/
// because Vercel would deploy every file in there as a function.)
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

export const sample = (name) => readFileSync(new URL(`../../docs/samples/${name}`, import.meta.url), 'utf8');

/** A fresh copy of a handler, with an empty cache. */
export async function load(name) {
  vi.resetModules();
  return (await import(`../../api/${name}.js`)).default;
}

/** Replace fetch. `reply` gets (url, init) and returns a Response, or throws. */
export function stubUpstream(reply) {
  const fetchMock = vi.fn(async (url, init) => reply(String(url), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export async function call(handler, url) {
  const headers = {};
  let body = null;
  const res = {
    statusCode: 200,
    setHeader: (k, v) => (headers[k.toLowerCase()] = v),
    end: (b) => (body = b),
  };
  await handler({ url, method: 'GET' }, res);
  const isJson = /json/.test(headers['content-type'] || '');
  return { status: res.statusCode, headers, body: isJson ? JSON.parse(body) : body };
}
