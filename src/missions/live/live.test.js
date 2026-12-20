import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import live from './index.js';

const CURRENT = {
  name: 'HST',
  line1: '1 20580U 90037B   26353.28148796  .00004458  00000+0  13096-3 0  9997',
  line2: '2 20580  28.4745  37.6224 0002320 164.6424 195.4243 15.32438599813756',
};
const START = Date.parse('2026-12-20T12:00:00Z'); // 22 days after the built-in elements
const query = () => ({ t: new Date().toISOString(), lat: 14.6, lon: 121, place: 'Manila' });

describe('live orbit data', () => {
  let online = false;
  let requests = 0;
  const fakeFetch = async () => {
    requests++;
    return online ? new Response(JSON.stringify(CURRENT)) : new Response('{"error":"Upstream timed out"}', { status: 504 });
  };
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    vi.stubGlobal('fetch', fakeFetch);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says why there are no passes when current elements cannot be loaded', async () => {
    const items = await live.listPhotos(query());
    expect(items).toHaveLength(1);
    expect(items[0].subtitle).toContain('could not be loaded');
    const obs = await live.getObservation('now');
    expect(obs.approximate).toBe(true);
    expect(obs.approxNotes[0]).toContain('Current orbit data could not be loaded');
    expect(Object.fromEntries(obs.extras.metadata)['Orbit data']).toContain('built-in copy');
    expect(requests).toBe(1); // not once per call
  });

  it('switches to current elements once the server answers again', async () => {
    online = true;
    vi.setSystemTime(START + 61000);
    const items = await live.listPhotos(query());
    expect(items.length).toBeGreaterThan(1); // passes
    const obs = await live.getObservation('now');
    expect(obs.approximate).toBe(false);
    expect(Object.fromEntries(obs.extras.metadata)['Orbit data']).toContain('current elements');
    expect(requests).toBe(2);
  });

  it('explains missing passes for a far-off date', async () => {
    const items = await live.listPhotos({ ...query(), t: '2027-06-01T12:00:00Z' });
    expect(items).toHaveLength(1);
    expect(items[0].subtitle).toContain('within 14 days');
  });
});
