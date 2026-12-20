import { afterEach, describe, it, expect, vi } from 'vitest';
import { call, load, stubUpstream } from './helpers.js';
import { pickExposure } from '../../api/_webb.js';

afterEach(() => vi.unstubAllGlobals());

const row = (obs_id, t_min, filters, instrument_name = 'NIRCAM/IMAGE') => ({ obs_id, target_name: 'x', t_min, t_max: t_min + 0.01, instrument_name, filters });
const page = (p = {}) => ({ instruments: ['NIRCam'], wavelengths: [2, 4.44], programmes: [], ...p });

describe('which observation made a Webb picture', () => {
  it('is the programme with the picture’s filters, not the earliest one', () => {
    const rows = [row('jw01111-a', 59800, 'F200W'), row('jw02222-a', 59900, 'F200W'), row('jw02222-b', 59901, 'F444W')];
    expect(pickExposure(page(), rows)).toEqual({ obs: rows[1], sure: true });
  });

  it('is not sure when several programmes fit equally', () => {
    const rows = [row('jw01111-a', 59800, 'F200W'), row('jw02222-a', 59900, 'F200W')];
    expect(pickExposure(page(), rows)).toEqual({ obs: rows[0], sure: false });
  });

  it('is the programme the page names', () => {
    const rows = [row('jw01111-a', 59800, 'F200W'), row('jw01111-b', 59800, 'F444W'), row('jw02222-a', 59900, 'F200W')];
    expect(pickExposure(page({ programmes: ['2222'] }), rows)).toEqual({ obs: rows[2], sure: true });
  });

  it('skips other instruments and other filters', () => {
    expect(pickExposure(page(), [row('jw01111-a', 59800, 'F200W', 'NIRISS/IMAGE'), row('jw02222-a', 59900, 'F115W')])).toBe(null);
  });
});

describe('/api/webb', () => {
  const html = `<a href="http://www.worldwidetelescope.org/wwtweb/ShowImage.aspx?name=x&amp;ra=83.63&amp;dec=22.01&amp;x=640&amp;y=600&amp;rotation=180&amp;scale=0.5">WWT</a>
    <tr><th>Release date:</th><td>1 December 2023, 16:00</td></tr>
    <div class="object_observation_div"><table><tr><td>2.0 &mu;m</td><td><a>NIRCam</a></td></tr></table></div>`;
  const upstreams = ({ rows = [], body = html } = {}) => (url) => {
    if (url.startsWith('https://esawebb.org/')) return new Response(body);
    if (url.startsWith('https://mast.stsci.edu/')) return new Response(JSON.stringify({ data: rows }));
    if (url.startsWith('https://ssd.jpl.nasa.gov/')) return new Response(JSON.stringify({ result: '$$SOE\n2459900.500000000, A.D. x, 1.1, -2.2, 3.4,\n$$EOE' }));
    throw new Error(`unexpected ${url}`);
  };

  it('says when the picture was taken and where Webb was', async () => {
    const upstream = stubUpstream(upstreams({ rows: [['jw01714-a', 'M1', 59900, 59900.1, 'NIRCAM/IMAGE', 'F200W']] }));
    const r = await call(await load('webb'), '/api/webb?id=weic2326a');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      obs: { obs_id: 'jw01714-a', instrument_name: 'NIRCAM/IMAGE', filters: 'F200W', t_min: 59900, sureProgramme: true },
      positionKm: [1, -2, 3],
    });
    const sql = new URL(upstream.mock.calls.find(([u]) => u.includes('mast'))[0]).searchParams.get('QUERY');
    expect(sql).toContain("obs_collection='JWST'");
    expect(sql).toContain(`t_min+0 <= ${Date.UTC(2023, 11, 1) / 86400000 + 40587}`); // taken before it was released
  });

  it('says so when no observation matches', async () => {
    stubUpstream(upstreams());
    expect((await call(await load('webb'), '/api/webb?id=weic2326a')).body).toEqual({ obs: null });
  });

  it('refuses pictures without a place on the sky', async () => {
    stubUpstream(upstreams({ body: '<title>An artwork</title>' }));
    expect((await call(await load('webb'), '/api/webb?id=weic2326a')).status).toBe(404);
  });
});
