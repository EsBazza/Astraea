// Shared helpers for the /api functions: a small in-memory TTL cache with a
// byte budget, upstream fetch with timeout, and response helpers.
// Files starting with "_" are not exposed as routes by Vercel.

const MAX_BYTES = 150 * 1024 * 1024; // keep memory bounded (images are the big ones)
const store = new Map(); // key -> { expires, size, value }
let totalBytes = 0;

function evict(key) {
  const entry = store.get(key);
  if (!entry) return;
  totalBytes -= entry.size;
  store.delete(key);
}

/**
 * Return a cached value or compute it. Concurrent callers share one in-flight promise.
 * @template T
 * @param {string} key
 * @param {number} ttlMs
 * @param {() => Promise<{ value: T, size?: number }>} fn
 * @returns {Promise<T>}
 */
export async function cached(key, ttlMs, fn) {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expires > now) {
    // refresh LRU position
    store.delete(key);
    store.set(key, hit);
    return hit.value;
  }
  if (hit) evict(key);

  const pending = inflight.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const { value, size = 1024 } = await fn();
      store.set(key, { expires: Date.now() + ttlMs, size, value });
      totalBytes += size;
      while (totalBytes > MAX_BYTES && store.size > 1) {
        evict(store.keys().next().value); // oldest first
      }
      return value;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}
const inflight = new Map();

export class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/**
 * fetch with a timeout; throws UpstreamError on non-2xx.
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number }} [opts]
 */
export async function upstream(url, opts = {}) {
  const { timeoutMs = 20000, ...init } = opts;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      headers: { 'User-Agent': 'mission-replay/0.1', ...(init.headers || {}) },
    });
    if (!res.ok) throw new UpstreamError(`Upstream ${res.status} for ${new URL(url).host}`, res.status === 404 ? 404 : 502);
    return res;
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError(err.name === 'AbortError' ? 'Upstream timed out' : `Upstream failed: ${err.message}`, 504);
  } finally {
    clearTimeout(timer);
  }
}

/** Parse the query string from a raw Node request (works in Vite dev and on Vercel). */
export function query(req) {
  return new URL(req.url, 'http://local').searchParams;
}

export function sendJson(res, status, body, cacheSeconds = 0) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheSeconds > 0 && status === 200) {
    res.setHeader('Cache-Control', `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`);
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.end(JSON.stringify(body));
}

export function sendError(res, err) {
  const status = err && err.status ? err.status : 500;
  sendJson(res, status, { error: err && err.message ? err.message : 'Internal error' });
}
