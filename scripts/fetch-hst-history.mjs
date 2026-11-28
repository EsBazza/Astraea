// ONE-TIME download of Hubble's (NORAD 20580) full orbital-element history from
// Space-Track.org, saved to data/private/ (git-ignored).
//
// Space-Track rules (docs/FINDINGS.md): the gp_history class may be queried
// "1 / lifetime" per object — "Once you download an object's history, you need
// to store it on your own servers; do not download it again." This script
// therefore makes exactly ONE request (login + query combined) and refuses to
// run again once the file exists. Login is cookie-based (login, query, logout).
//
//   1. put SPACETRACK_USER / SPACETRACK_PASS in .env
//   2. node scripts/fetch-hst-history.mjs
//   3. node scripts/pick-hst-tles.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const OUT_DIR = new URL('data/private/', ROOT);
const OUT = new URL('hst-gp-history.tle', OUT_DIR);
const META = new URL('hst-gp-history.meta.json', OUT_DIR);
const NORAD = '20580';

function readEnv() {
  const env = {};
  try {
    for (const line of readFileSync(new URL('.env', ROOT), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* no .env */
  }
  return { ...env, ...process.env };
}

if (existsSync(OUT) && !process.argv.includes('--force')) {
  console.error(
    `Already downloaded: ${OUT.pathname}\n` +
      'Space-Track allows the history query once per object per account, so this script will not run again.\n' +
      'Next step: node scripts/pick-hst-tles.mjs\n' +
      '(Only if the saved file is lost or corrupt: --force. Repeated downloads can get the account suspended.)',
  );
  process.exit(1);
}

const env = readEnv();
const user = env.SPACETRACK_USER;
const pass = env.SPACETRACK_PASS;
if (!user || !pass) {
  console.error('Missing SPACETRACK_USER or SPACETRACK_PASS in .env');
  process.exit(1);
}

// Whole history, oldest first, as two-line elements.
const query = `https://www.space-track.org/basicspacedata/query/class/gp_history/NORAD_CAT_ID/${NORAD}/orderby/EPOCH%20asc/format/tle`;

console.log('Requesting Hubble element history from Space-Track (single request, may take a minute)…');
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 10 * 60 * 1000);
let text;
let cookie = '';
try {
  // 1) log in; the session lives in a cookie (the old login+query single
  //    command is deprecated: "Single command deprecated. See API help for cookie use.")
  const login = await fetch('https://www.space-track.org/ajaxauth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ identity: user, password: pass }),
    signal: ctrl.signal,
    redirect: 'manual',
  });
  const loginBody = await login.text();
  cookie = (login.headers.getSetCookie ? login.headers.getSetCookie() : [login.headers.get('set-cookie') || ''])
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
  if (!login.ok || /failed/i.test(loginBody) || !cookie) {
    console.error(`Login failed (HTTP ${login.status}): ${loginBody.slice(0, 120)}`);
    console.error('Check SPACETRACK_USER / SPACETRACK_PASS in .env. No data query was made.');
    process.exit(1);
  }
  console.log('Logged in. Running the single history query…');

  // 2) the one gp_history query
  const res = await fetch(query, { headers: { Cookie: cookie }, signal: ctrl.signal });
  text = await res.text();
  if (!res.ok) {
    console.error(`Space-Track answered HTTP ${res.status}: ${text.slice(0, 200)}`);
    process.exit(1);
  }
} catch (err) {
  console.error(`Request failed: ${err.name === 'AbortError' ? 'timed out' : err.message}`);
  process.exit(1);
} finally {
  clearTimeout(timer);
  // 3) log out (best effort)
  if (cookie) await fetch('https://www.space-track.org/ajaxauth/logout', { headers: { Cookie: cookie } }).catch(() => {});
}

const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
const l1 = lines.filter((l) => l.startsWith(`1 ${NORAD}`));
const l2 = lines.filter((l) => l.startsWith(`2 ${NORAD}`));
if (!l1.length || l1.length !== l2.length) {
  console.error(`Unexpected response (${lines.length} lines). First 200 chars:\n${text.slice(0, 200)}`);
  console.error('Nothing was saved.');
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, lines.join('\n') + '\n');
const epochOf = (line1) => {
  const yy = +line1.slice(18, 20);
  const doy = +line1.slice(20, 32);
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  return new Date(Date.UTC(year, 0, 1) + (doy - 1) * 86400000).toISOString();
};
writeFileSync(
  META,
  JSON.stringify(
    {
      source: 'Space-Track.org (USSPACECOM), class gp_history',
      citation: 'Orbital data courtesy of Space-Track.org / USSPACECOM',
      norad: NORAD,
      downloaded: new Date().toISOString(),
      count: l1.length,
      firstEpoch: epochOf(l1[0]),
      lastEpoch: epochOf(l1[l1.length - 1]),
      note: 'Do not re-download (gp_history is limited to once per object). Kept out of git until redistribution terms are confirmed.',
    },
    null,
    1,
  ) + '\n',
);
console.log(`Saved ${l1.length.toLocaleString('en-US')} element sets (${epochOf(l1[0]).slice(0, 10)} → ${epochOf(l1[l1.length - 1]).slice(0, 10)}).`);
console.log('Next: node scripts/pick-hst-tles.mjs');
