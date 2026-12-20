import { describe, it, expect } from 'vitest';
import { PRESETS } from './createScene.js';

describe.each(Object.entries(PRESETS))('%s scene', (name, { near, far, skyRadius }) => {
  it('keeps the sky clear of the far plane despite 32-bit rounding', () => {
    // clip-space w - z at the sky's distance: how far inside the far plane it is
    const margin = (2 * near * (far - skyRadius)) / (far - near);
    const step = 2 ** (Math.floor(Math.log2(skyRadius)) - 23); // between neighbouring 32-bit floats there
    expect(margin / step).toBeGreaterThan(8); // a few roundings on the way, with room to spare
  });
});
