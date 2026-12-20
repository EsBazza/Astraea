import { describe, it, expect } from 'vitest';
import { findPictures, words } from '../../api/_search.js';
import { indexPictures } from '../../scripts/index-pictures.mjs';
import PICTURES from '../../api/_pictures.js';
import { CURATED as HUBBLE } from '../../src/missions/hubble/targets.js';
import { CURATED as WEBB } from '../../src/missions/webb/targets.js';

const ids = (list, q) => findPictures(list, q).map((p) => p.id);

describe('search words', () => {
  it('treats the ways of writing a catalogue name alike', () => {
    for (const s of ['M51', 'm 51', 'Messier 51', 'M-51']) expect(words(s), s).toEqual(['m51']);
    expect(words('The Galaxies and Nebulae of Boötes')).toEqual(['galaxy', 'nebula', 'boote']);
  });
});

describe('finding pictures', () => {
  const list = [
    ['a', 'Deep field', '', 'galaxy cluster'],
    ['b', 'Whirlpool Galaxy', 'M 51', 'spiral'],
    ['c', 'Two spirals', 'M 510', 'whirlpool'],
  ];
  it('puts matches in the title before names and descriptions', () => {
    expect(ids(list, 'whirlpool')).toEqual(['b', 'c']);
    expect(ids(list, 'galaxy')).toEqual(['b', 'a']);
  });
  it('needs every word', () => expect(ids(list, 'spiral galaxy')).toEqual(['b']));
  it('finds the start of a word, but not of a number', () => {
    expect(ids(list, 'whirl')).toEqual(['b', 'c']);
    expect(ids(list, 'messier 51')).toEqual(['b']);
  });
  it('finds nothing for words that say nothing', () => expect(ids(list, 'the of')).toEqual([]));
});

describe('the picture list', () => {
  it('leaves out pictures without coordinates or by another telescope', () => {
    const item = (ID, Facility, Spatial) => ({ ID, Title: ID, Description: '<p>Text</p>', Priority: 1, PublicationDate: '2026', Subject: {}, Assets: [{ ObservationData: { Facility, Spatial } }] });
    const items = [item('good1', ['Hubble Space Telescope'], { Scale: [1, 1] }), item('other1', ['James Webb Space Telescope'], { Scale: [1, 1] }), item('art1', [], undefined)];
    expect(indexPictures(items, /hubble/i)).toEqual([['good1', 'good1', '', 'text']]);
  });

  it('has the curated pictures, each once', () => {
    for (const [site, curated] of [['hubble', HUBBLE], ['webb', WEBB]]) {
      const have = PICTURES[site].map(([id]) => id);
      expect(new Set(have).size).toBe(have.length);
      expect(curated.map((t) => t.esaId).filter((id) => !have.includes(id)), site).toEqual([]);
    }
  });
});
