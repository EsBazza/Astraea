/** Fetch JSON from our own /api with a readable error. */
export async function getJson(url, { timeoutMs = 60000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* non-JSON */
    }
    if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
    return body;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
