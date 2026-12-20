import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

const REG = { ra: 83.63, dec: 22.01, refX: 640, refY: 500, arcsecPerPx: 0.5, rotationDeg: 0, width: 1280, height: 1000, title: 'Crab Nebula', credit: 'NASA', released: '2023-12-01' };
const FOUND = { obs: { obs_id: 'jw01714-a', instrument_name: 'NIRCAM/IMAGE', filters: 'F200W', t_min: 59900, sureProgramme: true }, positionKm: [700000, -1200000, -500000] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

let webb;
let lookup; // what /api/webb answers
beforeEach(async () => {
  vi.resetModules();
  webb = (await import('./index.js')).default;
  vi.stubGlobal('fetch', vi.fn(async (url) => (url.startsWith('/api/webb') ? lookup() : url.includes('op=search') ? json([{ id: 'weic2326a', title: 'Crab (NIRCam)' }]) : json(REG))));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a searched Webb picture', () => {
  it('is listed with the id that opens it', async () => {
    const [p] = await webb.listPhotos({ q: 'crab' });
    expect(p).toMatchObject({ id: 'esa:weic2326a', title: 'Crab (NIRCam)', thumbUrl: 'https://cdn.esawebb.org/archives/images/thumb300y/weic2326a.jpg' });
  });

  it('gets the full replay when the lookup is quick', async () => {
    lookup = () => json(FOUND);
    const obs = await webb.getObservation('esa:weic2326a');
    expect(obs.extras.still).toBeUndefined();
    expect(obs.satellitePosition).toEqual(FOUND.positionKm);
    expect(obs.timestamp.toISOString().slice(0, 10)).toBe('2022-11-17');
  });

  it('is shown first and gets its replay later when the lookup is slow', async () => {
    vi.useFakeTimers();
    let answer;
    lookup = () => new Promise((resolve) => (answer = () => resolve(json(FOUND))));
    const opening = webb.getObservation('esa:weic2326a');
    await vi.advanceTimersByTimeAsync(6000);
    const obs = await opening;
    expect(obs.extras.still.note).toContain('Still finding');
    expect(Math.hypot(...obs.satellitePosition)).toBeCloseTo(1.5e6, -2);
    answer();
    const full = await obs.extras.still.ready;
    expect(full.extras.still).toBeUndefined();
    expect(full.satellitePosition).toEqual(FOUND.positionKm);
  });

  it('is shown without a replay when no observation matches', async () => {
    lookup = () => json({ obs: null });
    const { still } = (await webb.getObservation('esa:weic2326a')).extras;
    expect(still.note).toContain('No public Webb observation');
    expect(still.ready).toBeUndefined();
  });

  it('can be tried again when the archive did not answer', async () => {
    lookup = () => json({ error: 'down' }, 504);
    expect((await webb.getObservation('esa:weic2326a')).extras.still.note).toContain('did not answer');
    lookup = () => json(FOUND);
    expect((await webb.getObservation('esa:weic2326a')).extras.still).toBeUndefined();
  });
});
