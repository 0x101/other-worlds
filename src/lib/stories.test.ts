import { describe, expect, it } from 'vitest';
import { END_OF_CONSTELLATIONS_MOMENTS, normalizeStoryStep, storyMoment, storyObserver } from './stories';

describe('The End of Constellations authored story', () => {
  it('defines exactly three canonical Sun → Barnard → Sun moments', () => {
    expect(END_OF_CONSTELLATIONS_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3]);
    expect(END_OF_CONSTELLATIONS_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'barnard', 'sun']);
    for (const step of [1, 2, 3] as const) expect(storyObserver(step)).toBe(storyMoment(step).observer);
  });

  it('defaults only an omitted step to the opening and rejects malformed steps', () => {
    expect(normalizeStoryStep(null)).toBe(1);
    expect([1, 2, 3].map((step) => normalizeStoryStep(String(step)))).toEqual([1, 2, 3]);
    for (const invalid of ['', '0', '4', '01', '+1', '1.0', 'barnard', ' 1']) expect(normalizeStoryStep(invalid)).toBeNull();
  });

  it('keeps measured/derived source geometry distinct from the imagined unofficial thread', () => {
    for (const moment of END_OF_CONSTELLATIONS_MOMENTS) {
      expect(moment.body).toMatch(/Gaia|IAU|catalogue|sources/);
      expect(moment.body.toLowerCase()).not.toContain('observed surface');
      expect(moment.body.toLowerCase()).not.toContain('live sky');
    }
    expect(storyMoment(1).body).toContain('only the connecting lines are imagined');
    expect(storyMoment(1).body).toContain('not an IAU constellation');
    expect(storyMoment(2).body).toContain('vector is subtracted');
    expect(storyMoment(3).body).toContain('not official stick figures');
  });
});
