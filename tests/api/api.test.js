import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { call, load, sample, stubUpstream } from './helpers.js';

const image = (bytes, type = 'image/jpeg') => new Response(Buffer.from(bytes), { headers: { 'content-type': type } });
const down = () => {
  throw new Error('connect refused');
};

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-20T12:00:00Z') }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('bad parameters are refused without contacting anyone', () => {
  it.each([
    ['epic', ''],
    ['epic', 'date=2024-1-1'],
    ['epic', 'date=../../etc'],
    ['epic-image', 'path=../../../etc/passwd'],
    ['epic-image', 'path=https://example.com/a.jpg'],
    ['epic-image', 'path=2024/01/19/jpg/epic_1b_20240119002713.png'],
    ['esa', ''],
    ['esa', 'op=search&q='],
    ['esa', `op=search&q=${'x'.repeat(61)}`],
    ['esa', 'op=registration&id=../admin'],
    ['hips', 'ra=400&dec=0&fov=1'],
    ['hips', 'ra=10&dec=91&fov=1'],
    ['hips', 'ra=10&dec=0&fov=abc'],
    ['hla', 'ra=10&dec=-91'],
    ['hla', 'ra=10&dec=0&size=5'],
    ['mast', 'op=delete'],
    ['mast', 'op=lookup&name='],
    ['mast', 'op=observations&dec=1'],
    ['mast', 'op=observations&ra=1&dec=95'],
    ['esa', 'op=search&q=crab&site=example.com'],
    ['esa', 'op=search&q=crab&site=constructor'],
    ['webb', ''],
    ['webb', 'id=../admin'],
    ['sun', 'date=nonsense'],
    ['sun', 'date=2009-01-01T00:00:00Z'],
    ['sun', 'date=2027-06-01T00:00:00Z'],
    ['sun', 'date=2024-05-11T00:00:00Z&scale=500'],
    ['tle', 'catnr=25544'],
    ['hst-tle', 't=nonsense'],
  ])('/api/%s?%s', async (name, qs) => {
    const upstream = stubUpstream(down);
    const r = await call(await load(name), `/api/${name}?${qs}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toBeTruthy();
    expect(r.headers['cache-control']).toBe('no-store');
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('/api/epic', () => {
  it('lists the available dates, newest first, and caches them', async () => {
    const upstream = stubUpstream(() => new Response(sample('epic_natural_all.json')));
    const epic = await load('epic');
    const r = await call(epic, '/api/epic?op=dates');
    expect(r.status).toBe(200);
    expect(r.body.length).toBeGreaterThan(3000);
    expect(r.body[0] > r.body[1]).toBe(true);
    expect(r.body[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await call(epic, '/api/epic?op=dates');
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('passes on the fields the replay needs', async () => {
    stubUpstream(() => new Response(sample('epic_natural_2024-01-19.json')));
    const r = await call(await load('epic'), '/api/epic?date=2024-01-19');
    for (const k of ['image', 'centroid_coordinates', 'dscovr_j2000_position', 'sun_j2000_position', 'lunar_j2000_position', 'attitude_quaternions']) {
      expect(r.body[0], k).toHaveProperty(k);
    }
  });

  it('reports an upstream failure and tries again next time', async () => {
    let up = false;
    stubUpstream(() => (up ? new Response('[]') : new Response('oops', { status: 500 })));
    const epic = await load('epic');
    const bad = await call(epic, '/api/epic?date=2024-01-19');
    expect(bad.status).toBe(502);
    expect(bad.headers['cache-control']).toBe('no-store');
    up = true;
    expect((await call(epic, '/api/epic?date=2024-01-19')).status).toBe(200);
  });
});

describe('/api/epic-image', () => {
  const url = '/api/epic-image?path=2024/01/19/jpg/epic_1b_20240119002713.jpg';

  it('serves an archive image with long caching', async () => {
    const upstream = stubUpstream(() => image([1, 2, 3]));
    const r = await call(await load('epic-image'), url);
    expect(r.status).toBe(200);
    expect([...r.body]).toEqual([1, 2, 3]);
    expect(r.headers['content-type']).toBe('image/jpeg');
    expect(r.headers['cache-control']).toContain('immutable');
    expect(upstream.mock.calls[0][0]).toBe('https://epic.gsfc.nasa.gov/archive/natural/2024/01/19/jpg/epic_1b_20240119002713.jpg');
  });

  it('keeps a missing image a 404', async () => {
    stubUpstream(() => new Response('', { status: 404 }));
    expect((await call(await load('epic-image'), url)).status).toBe(404);
  });
});

describe('/api/tle', () => {
  const tleUrl = '/api/tle?catnr=20580';

  it('parses the CelesTrak answer', async () => {
    stubUpstream(() => new Response(sample('celestrak_hst.tle')));
    const r = await call(await load('tle'), tleUrl);
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('HST');
    expect(r.body.line1).toMatch(/^1 20580/);
    expect(r.body.line2).toMatch(/^2 20580/);
  });

  it('retries once', async () => {
    let n = 0;
    const upstream = stubUpstream(() => (n++ ? new Response(sample('celestrak_hst.tle')) : down()));
    expect((await call(await load('tle'), tleUrl)).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('keeps serving the last good elements when CelesTrak goes down', async () => {
    let up = true;
    stubUpstream(() => (up ? new Response(sample('celestrak_hst.tle')) : down()));
    const tle = await load('tle');
    const first = await call(tle, tleUrl);
    up = false;
    vi.setSystemTime(Date.now() + 7 * 3600 * 1000); // past the 6 h cache
    const later = await call(tle, tleUrl);
    expect(later.status).toBe(200);
    expect(later.body).toEqual(first.body);
  });

  it('answers an error, not junk, when there are no elements', async () => {
    stubUpstream(() => new Response('No GP data found'));
    const r = await call(await load('tle'), tleUrl);
    expect(r.status).toBe(502);
    expect(r.body.error).toContain('no TLE');
  });
});

describe('/api/mast', () => {
  it('resolves a name', async () => {
    stubUpstream(() => new Response(sample('mast_name_lookup_m42.json')));
    const r = await call(await load('mast'), '/api/mast?op=lookup&name=M42');
    expect(r.body.ra).toBeCloseTo(83.82, 1);
    expect(r.body.dec).toBeCloseTo(-5.39, 1);
  });

  it('says so when a name is unknown', async () => {
    stubUpstream(() => new Response('{"resolvedCoordinate":[]}'));
    const r = await call(await load('mast'), '/api/mast?op=lookup&name=Nowhere');
    expect(r.status).toBe(404);
    expect(r.body.error).toContain('Nowhere');
  });

  const rows = (...r) => () => new Response(JSON.stringify({ data: r }));
  const sentQuery = (upstream, i = 0) => new URL(upstream.mock.calls[i][0]).searchParams.get('QUERY');

  it('asks for the earliest real exposure of a field', async () => {
    const upstream = stubUpstream(rows(['first', 'M42', 53000, 53000.01, 'ACS/WFC', 'F814W']));
    const r = await call(await load('mast'), '/api/mast?op=observations&ra=83.82&dec=-5.39&from=49000&to=56000');
    expect(r.body).toEqual({ earliest: { obs_id: 'first', target_name: 'M42', t_min: 53000, t_max: 53000.01, instrument_name: 'ACS/WFC', filters: 'F814W' } });
    const sql = sentQuery(upstream);
    expect(sql).toMatch(/^SELECT TOP 1 .* ORDER BY t_min$/);
    for (const part of ["obs_collection='HST'", 's_dec BETWEEN -5.490000 AND -5.290000', 't_min+0 >= 49000', 't_min+0 <= 56000', "NOT LIKE 'hst_skycell%'", "'DARK'"]) expect(sql).toContain(part);
  });

  it('finds fields that straddle RA 0h', async () => {
    const upstream = stubUpstream(rows());
    const mast = await load('mast');
    await call(mast, '/api/mast?op=observations&ra=0.02&dec=0');
    await call(mast, '/api/mast?op=observations&ra=359.98&dec=0');
    for (const i of [0, 1]) expect(sentQuery(upstream, i)).toMatch(/\(s_ra >= 359\.\d+ OR s_ra <= 0\.\d+\)/);
  });

  it('asks again when a request fails', async () => {
    let n = 0;
    stubUpstream(() => (n++ ? rows(['a', 'b', 1, 2, 'c', 'd'])() : new Response('busy', { status: 503 })));
    expect((await call(await load('mast'), '/api/mast?op=observations&ra=1&dec=1')).body.earliest.obs_id).toBe('a');
  });

  it('returns null when nothing was observed there', async () => {
    stubUpstream(rows());
    expect((await call(await load('mast'), '/api/mast?op=observations&ra=1&dec=1')).body).toEqual({ earliest: null });
  });
});

describe('/api/esa', () => {
  it('lists the pictures of a search that have a place on the sky', async () => {
    const list = `var images = [{ id: 'heic0515a', title: 'Crab Nebula &amp; friends', width: 3864 }, { id: 'opo9901b', title: 'Hoag\\'s Object', width: 10 }, { id: 'art1', title: 'An artwork' }, { id: 'gone1', title: 'Missing' }];`;
    const upstream = stubUpstream((url) => {
      if (url.includes('?search=')) return new Response(list);
      if (url.includes('gone1')) return new Response('', { status: 404 });
      return new Response(url.includes('art1') ? '<title>An artwork</title>' : page);
    });
    const r = await call(await load('esa'), '/api/esa?op=search&q=crab&site=webb');
    expect(r.body).toEqual([
      { id: 'heic0515a', title: 'Crab Nebula & friends' },
      { id: 'opo9901b', title: "Hoag's Object" },
    ]);
    expect(upstream.mock.calls.every(([url]) => url.startsWith('https://esawebb.org/'))).toBe(true);
  });

  const page = `<title>Crab Nebula | ESA/Hubble</title>
    <a href="http://www.worldwidetelescope.org/wwtweb/ShowImage.aspx?name=x&amp;ra=83.63&amp;dec=22.01&amp;x=640&amp;y=600&amp;rotation=144.94&amp;scale=0.5">WWT</a>
    <tr><th>Release date:</th><td>1 December 2005, 16:00</td></tr>
    <div class="credit"><p>Credit: NASA, <a href="#">ESA</a></p></div>`;
  // the smallest JPEG header with a frame size: 1280 x 1000
  const jpeg = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1000 >> 8, 1000 & 255, 1280 >> 8, 1280 & 255, 3, 0, 0, 0, 0];

  it('reads the sky registration and the picture size', async () => {
    stubUpstream((url) => (url.endsWith('.jpg') ? image(jpeg) : new Response(page)));
    const r = await call(await load('esa'), '/api/esa?op=registration&id=heic0515a');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ra: 83.63, dec: 22.01, refX: 640, refY: 600, arcsecPerPx: 0.5, rotationDeg: -35.06, width: 1280, height: 1000, released: '2005-12-01', credit: 'NASA, ESA' });
  });

  it('says so when a picture has no registration', async () => {
    stubUpstream(() => new Response('<title>An artwork</title>'));
    const r = await call(await load('esa'), '/api/esa?op=registration&id=heic0515a');
    expect(r.status).toBe(404);
    expect(r.body.error).toContain('no sky registration');
  });
});

describe('/api/hla', () => {
  const cols = ['Dataset', 'Title', 'Mode', 'Level', 'Detector', 'Aperture', 'Spectral_Elt', 'NExposures', 'ExpTime', 'StartTime', 'PropID', 'PI_Name', 'Target', 'URL', 'naxis', 'crpix', 'crval', 'cd_matrix'];
  const row = (o) => {
    const v = { Dataset: 'a', Title: 't', Mode: 'IMAGE', Level: '2', Detector: 'WFC3/UVIS', Aperture: 'UVIS', Spectral_Elt: 'F606W', NExposures: '2', ExpTime: '900', StartTime: '2011-01-01 00:00:00', PropID: '1', PI_Name: 'P', Target: 'M57', URL: '<![CDATA[https://hla.stsci.edu/x?red=a&amp;format=jpeg]]>', naxis: '4000 4100', crpix: '2000 2050', crval: '283.4 33.03', cd_matrix: '-1e-5 0 0 1e-5', ...o };
    return `<TR>${cols.map((c) => `<TD>${v[c]}</TD>`).join('')}</TR>`;
  };
  const table = (rows) => `<VOTABLE>${cols.map((c) => `<FIELD ID="${c}" datatype="char"/>`).join('')}<TABLEDATA>${rows.map(row).join('')}</TABLEDATA></VOTABLE>`;

  it('keeps usable images, newest first, with their WCS', async () => {
    stubUpstream(() => new Response(table([{ Dataset: 'old' }, { Dataset: 'new', StartTime: '2020-05-05 01:02:03' }, { Dataset: 'spectrum', Mode: 'SPECTRUM' }, { Dataset: 'raw', Level: '1' }, { Dataset: 'det', Spectral_Elt: 'detection' }, { Dataset: 'nowcs', cd_matrix: '' }])));
    const r = await call(await load('hla'), '/api/hla?ra=283.4&dec=33.03');
    expect(r.body.images.map((i) => i.dataset)).toEqual(['new', 'old']);
    expect(r.body.images[0]).toMatchObject({ start: '2020-05-05T01:02:03Z', url: 'https://hla.stsci.edu/x?red=a&format=jpeg', naxis: [4000, 4100], crval: [283.4, 33.03], cd: [-1e-5, 0, 0, 1e-5] });
  });
});

describe('/api/hips', () => {
  it('retries once and shares the cache between equivalent requests', async () => {
    let n = 0;
    const upstream = stubUpstream(() => (n++ ? image([9]) : down()));
    const hips = await load('hips');
    expect((await call(hips, '/api/hips?ra=83.6331&dec=22.0145&fov=0.5')).status).toBe(200);
    expect((await call(hips, '/api/hips?ra=83.633101&dec=22.0145&fov=0.50&px=999')).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('reports a timeout as 504', async () => {
    stubUpstream(() => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    });
    const r = await call(await load('hips'), '/api/hips?ra=1&dec=1&fov=1');
    expect(r.status).toBe(504);
    expect(r.body.error).toContain('timed out');
  });
});

describe('/api/sun', () => {
  it('asks Helioviewer for the minute and serves the PNG', async () => {
    const upstream = stubUpstream(() => image([7], 'image/png'));
    const r = await call(await load('sun'), '/api/sun?date=2024-05-11T04:00:20Z&px=160&scale=15');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(new URL(upstream.mock.calls[0][0]).searchParams.get('date')).toBe('2024-05-11T04:00:00Z');
  });

  it('does not pass off a JSON error as a picture', async () => {
    stubUpstream(() => Response.json({ error: 'no data' }));
    expect((await call(await load('sun'), '/api/sun?date=2024-05-11T04:00:00Z')).status).toBe(502);
  });
});
