import { describe, expect, it } from 'vitest';
import { A_WORLD_AROUND_ANOTHER_STAR, END_OF_CONSTELLATIONS, LOOKING_BACK, STORIES, THE_MOVING_SKY, YOU_ARE_HERE, normalizeStoryName, normalizeStoryStep, storyMoment, storyObserver } from './stories';

const END_OF_CONSTELLATIONS_MOMENTS = STORIES[END_OF_CONSTELLATIONS].moments;
const YOU_ARE_HERE_MOMENTS = STORIES[YOU_ARE_HERE].moments;
const WORLD_STORY_MOMENTS = STORIES[A_WORLD_AROUND_ANOTHER_STAR].moments;
const MOVING_SKY_MOMENTS = STORIES[THE_MOVING_SKY].moments;
const LOOKING_BACK_MOMENTS = STORIES[LOOKING_BACK].moments;

describe('The End of Constellations authored story', () => {
  it('defines exactly three canonical Sun → Barnard → Sun moments', () => {
    expect(END_OF_CONSTELLATIONS_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3]);
    expect(END_OF_CONSTELLATIONS_MOMENTS.map((moment) => moment.view)).toEqual(['neighbourhood', 'neighbourhood', 'neighbourhood']);
    expect(END_OF_CONSTELLATIONS_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'barnard', 'sun']);
    for (const step of [1, 2, 3] as const) expect(storyObserver(END_OF_CONSTELLATIONS, step)).toBe(storyMoment(END_OF_CONSTELLATIONS, step).observer);
  });

  it('defaults only an omitted step to the opening and rejects malformed steps', () => {
    expect(normalizeStoryStep(END_OF_CONSTELLATIONS, null)).toBe(1);
    expect([1, 2, 3].map((step) => normalizeStoryStep(END_OF_CONSTELLATIONS, String(step)))).toEqual([1, 2, 3]);
    for (const invalid of ['', '0', '4', '01', '+1', '1.0', 'barnard', ' 1']) expect(normalizeStoryStep(END_OF_CONSTELLATIONS, invalid)).toBeNull();
  });

  it('keeps measured/derived source geometry distinct from the imagined unofficial thread', () => {
    for (const moment of END_OF_CONSTELLATIONS_MOMENTS) {
      expect(moment.body).toMatch(/Gaia|IAU|catalogue|sources/);
      expect(moment.body.toLowerCase()).not.toContain('observed surface');
      expect(moment.body.toLowerCase()).not.toContain('live sky');
    }
    expect(storyMoment(END_OF_CONSTELLATIONS, 1).body).toContain('only the connecting lines are imagined');
    expect(storyMoment(END_OF_CONSTELLATIONS, 1).body).toContain('not an IAU constellation');
    expect(storyMoment(END_OF_CONSTELLATIONS, 2).body).toContain('vector is subtracted');
    expect(storyMoment(END_OF_CONSTELLATIONS, 3).body).toContain('not official stick figures');
  });
});

describe('You Are Here authored story', () => {
  it('defines five explicit places from Earth to schematic look-back home', () => {
    expect(YOU_ARE_HERE_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3, 4, 5]);
    expect(YOU_ARE_HERE_MOMENTS.map((moment) => moment.view)).toEqual(['earth', 'solar', 'neighbourhood', 'system', 'lookback']);
    expect(YOU_ARE_HERE_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'sun', 'sun', 'sun', 'sun']);
    expect(YOU_ARE_HERE_MOMENTS.slice(3).map((moment) => moment.planetName)).toEqual(['TRAPPIST-1 e', 'TRAPPIST-1 e']);
    expect(YOU_ARE_HERE_MOMENTS.at(-1)?.action).toBe('Return to Earth');
  });

  it('validates its own step bound and exact story name without accepting another story’s route', () => {
    expect(normalizeStoryName('you-are-here')).toBe(YOU_ARE_HERE);
    expect(normalizeStoryName('end-of-constellations')).toBe(END_OF_CONSTELLATIONS);
    expect(normalizeStoryName('You-Are-Here')).toBeNull();
    expect(normalizeStoryStep(YOU_ARE_HERE, null)).toBe(1);
    expect([1, 2, 3, 4, 5].map((step) => normalizeStoryStep(YOU_ARE_HERE, String(step)))).toEqual([1, 2, 3, 4, 5]);
    for (const invalid of ['0', '6', '04', ' 1', '1.0', 'earth']) expect(normalizeStoryStep(YOU_ARE_HERE, invalid)).toBeNull();
  });

  it('keeps each place’s measured, derived, and imagined limits attached to the narrative', () => {
    expect(storyMoment(YOU_ARE_HERE, 1).body).toContain('not a live cloud view');
    expect(storyMoment(YOU_ARE_HERE, 2).body).toContain('No live, light-time- or aberration-corrected sky');
    expect(storyMoment(YOU_ARE_HERE, 3).body).toContain('not a Gaia crossmatch');
    expect(storyMoment(YOU_ARE_HERE, 3).body).toContain('not a complete census');
    expect(storyMoment(YOU_ARE_HERE, 4).body).toContain('phases illustrative');
    expect(storyMoment(YOU_ARE_HERE, 5).body).toContain('not an observed view');
    for (const moment of YOU_ARE_HERE_MOMENTS) expect(moment.evidence.length).toBeGreaterThan(30);
  });
});


describe('The Moving Sky authored story', () => {
  it('defines three chronological Sun-observer moments over the existing Gaia model', () => {
    expect(MOVING_SKY_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3]);
    expect(MOVING_SKY_MOMENTS.map((moment) => moment.view)).toEqual(['neighbourhood', 'neighbourhood', 'neighbourhood']);
    expect(MOVING_SKY_MOMENTS.map((moment) => moment.gaiaYearOffset)).toEqual([-10000, 0, 10000]);
    expect(MOVING_SKY_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'sun', 'sun']);
    expect(MOVING_SKY_MOMENTS.at(-1)?.action).toBe('Return to Earth');
  });

  it('normalizes only its exact name and three strict steps', () => {
    expect(normalizeStoryName('the-moving-sky')).toBe(THE_MOVING_SKY);
    expect(normalizeStoryName('The-Moving-Sky')).toBeNull();
    expect(normalizeStoryStep(THE_MOVING_SKY, null)).toBe(1);
    expect([1, 2, 3].map((step) => normalizeStoryStep(THE_MOVING_SKY, String(step)))).toEqual([1, 2, 3]);
    for (const invalid of ['', '0', '4', '03', '+1', '1.0', 'future', ' 1']) expect(normalizeStoryStep(THE_MOVING_SKY, invalid)).toBeNull();
  });

  it('keeps measured astrometry, derived motion, fixed display distances, and model limits distinct', () => {
    expect(storyMoment(THE_MOVING_SKY, 1).body).toContain('zero radial velocity by assumption');
    expect(storyMoment(THE_MOVING_SKY, 1).body).toContain('not a reconstructed ancient sky');
    expect(storyMoment(THE_MOVING_SKY, 2).body).toContain('not today’s live sky');
    expect(storyMoment(THE_MOVING_SKY, 2).body).toContain('J2016.0');
    expect(storyMoment(THE_MOVING_SKY, 3).body).toContain('fixed logarithmic display radii');
    expect(storyMoment(THE_MOVING_SKY, 3).body).toContain('no selected-time distance interval');
    expect(storyMoment(THE_MOVING_SKY, 3).body).toContain('not an observed future sky');
    for (const moment of MOVING_SKY_MOMENTS) expect(moment.evidence).toContain('fixed reference-distance display');
  });
});


describe('Looking Back authored story', () => {
  it('defines three explicit Earth → Barnard observer → TRAPPIST-1 look-back moments', () => {
    expect(LOOKING_BACK_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3]);
    expect(LOOKING_BACK_MOMENTS.map((moment) => moment.view)).toEqual(['earth', 'neighbourhood', 'lookback']);
    expect(LOOKING_BACK_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'barnard', 'sun']);
    expect(LOOKING_BACK_MOMENTS.map((moment) => moment.planetName)).toEqual([undefined, undefined, 'TRAPPIST-1 e']);
    expect(LOOKING_BACK_MOMENTS.at(-1)?.action).toBe('Return to Earth');
  });

  it('normalizes only its exact name and three strict steps', () => {
    expect(normalizeStoryName('looking-back')).toBe(LOOKING_BACK);
    expect(normalizeStoryName('Looking-Back')).toBeNull();
    expect(normalizeStoryStep(LOOKING_BACK, null)).toBe(1);
    expect([1, 2, 3].map((step) => normalizeStoryStep(LOOKING_BACK, String(step)))).toEqual([1, 2, 3]);
    for (const invalid of ['', '0', '4', '03', '+1', '1.0', 'home', ' 1']) expect(normalizeStoryStep(LOOKING_BACK, invalid)).toBeNull();
  });

  it('keeps composite Earth imagery, derived observer geometry, and schematic home direction distinct', () => {
    expect(storyMoment(LOOKING_BACK, 1).body).toContain('not a live cloud view');
    expect(storyMoment(LOOKING_BACK, 2).body).toContain('selected-time vector is subtracted');
    expect(storyMoment(LOOKING_BACK, 2).body).toContain('exact negative observer vector');
    expect(storyMoment(LOOKING_BACK, 2).body).toContain('not an observed sky');
    expect(storyMoment(LOOKING_BACK, 3).body).toContain('Earth remains unresolved');
    expect(storyMoment(LOOKING_BACK, 3).body).toContain('not an observed sky');
    for (const moment of LOOKING_BACK_MOMENTS) expect(moment.evidence.length).toBeGreaterThan(30);
  });
});


describe('A World Around Another Star authored story', () => {
  it('defines a canonical archive system → portrait → schematic look-back encounter', () => {
    expect(WORLD_STORY_MOMENTS.map((moment) => moment.step)).toEqual([1, 2, 3]);
    expect(WORLD_STORY_MOMENTS.map((moment) => moment.view)).toEqual(['system', 'planet', 'lookback']);
    expect(WORLD_STORY_MOMENTS.map((moment) => moment.planetName)).toEqual(['TRAPPIST-1 e', 'TRAPPIST-1 e', 'TRAPPIST-1 e']);
    expect(WORLD_STORY_MOMENTS.map((moment) => moment.observer)).toEqual(['sun', 'sun', 'sun']);
    expect(WORLD_STORY_MOMENTS.at(-1)?.action).toBe('Return to Earth');
  });

  it('normalizes only its exact name and three strict steps', () => {
    expect(normalizeStoryName('a-world-around-another-star')).toBe(A_WORLD_AROUND_ANOTHER_STAR);
    expect(normalizeStoryName('A-World-Around-Another-Star')).toBeNull();
    expect(normalizeStoryStep(A_WORLD_AROUND_ANOTHER_STAR, null)).toBe(1);
    expect([1, 2, 3].map((step) => normalizeStoryStep(A_WORLD_AROUND_ANOTHER_STAR, String(step)))).toEqual([1, 2, 3]);
    for (const invalid of ['', '0', '4', '03', '+1', '1.0', 'planet', ' 1']) expect(normalizeStoryStep(A_WORLD_AROUND_ANOTHER_STAR, invalid)).toBeNull();
  });

  it('keeps archive evidence, imagined portrait art, and schematic home geometry distinct', () => {
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 1).body).toContain('seven catalogued worlds');
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 1).body).toContain('phases illustrative');
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 2).body).toContain('measured and derived evidence');
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 2).body).toContain('not an observed surface');
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 3).body).toContain('Earth remains unresolved');
    expect(storyMoment(A_WORLD_AROUND_ANOTHER_STAR, 3).body).toContain('not an observed sky');
    for (const moment of WORLD_STORY_MOMENTS) expect(moment.evidence.length).toBeGreaterThan(30);
  });
});
