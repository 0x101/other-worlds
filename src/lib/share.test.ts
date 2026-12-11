import { describe, expect, it } from 'vitest';
import { exactJourneyUrl, exactShareUrl, factsForTemplate, orbitalStudyModel, SHARE_TEMPLATE_SPECS, shareFacts, shareFilename } from './share';
import { DEFAULT_JOURNEY } from './urlState';
import { makePlanet } from '../test/fixtures';

describe('finished Share template mapping', () => {
  it('uses only source or transparently derived numeric facts', () => {
    const facts = shareFacts(makePlanet({ pl_rade: 2, pl_bmasse: 8, pl_orbper: 3, pl_insol: 4 }));
    expect(facts.slice(0, 4)).toEqual([
      { label: 'LOCAL YEAR', value: '3 days', status: 'MEASURED' },
      { label: 'RADIUS', value: '2 R⊕', status: 'MEASURED' },
      { label: 'SURFACE GRAVITY', value: '2 × Earth', status: 'DERIVED' },
      { label: 'STARLIGHT', value: '4 × Earth', status: 'MEASURED' },
    ]);
  });

  it('labels a sub-two-day hour conversion as derived', () => {
    expect(shareFacts(makePlanet({ pl_orbper: 0.5 }))[0]).toEqual({ label: 'LOCAL YEAR', value: '12 Earth hours', status: 'DERIVED' });
  });

  it('maps Portrait to one fact, Field Note to a small set, and Orbital Study to system data', () => {
    const planet = makePlanet({ pl_rade: 2, pl_bmasse: 8, pl_orbper: 3, pl_insol: 4, pl_eqt: 500, sy_dist: 10 });
    expect(factsForTemplate(planet, 'portrait')).toHaveLength(1);
    expect(factsForTemplate(planet, 'field-note')).toHaveLength(4);
    expect(factsForTemplate(planet, 'orbital-study')).toEqual([]);
  });

  it('omits missing facts without zero substitution', () => {
    const planet = makePlanet();
    expect(shareFacts(planet)).toEqual([]);
    expect(factsForTemplate(planet, 'portrait')).toEqual([]);
    expect(factsForTemplate(planet, 'field-note')).toEqual([]);
    const study = orbitalStudyModel(planet, [planet]);
    expect(study.rows[0]).toMatchObject({ period: null, eccentricity: null, radius: null });
    expect(study.hostFacts).toEqual([]);
  });

  it('uses real sibling values and omits unknown fields in Orbital Study', () => {
    const selected = makePlanet({ pl_name: 'Example b', hostname: 'Example', pl_orbper: 2, pl_rade: 1 });
    const sibling = makePlanet({ pl_name: 'Example c', hostname: 'Example', pl_orbper: null, pl_orbeccen: null, pl_rade: 3 });
    const study = orbitalStudyModel(selected, [sibling, selected]);
    expect(study.rows.map((row) => row.name)).toEqual(['Example b', 'Example c']);
    expect(study.rows[0]).toMatchObject({ selected: true, period: '2 days', radius: '1 R⊕' });
    expect(study.rows[1]).toMatchObject({ selected: false, period: null, eccentricity: null, radius: '3 R⊕' });
    expect(study.fingerprint).toEqual(study.fingerprint);
  });

  it('bounds long sibling lists while retaining the real total', () => {
    const selected = makePlanet({ pl_name: 'Example 00', hostname: 'Example' });
    const siblings = Array.from({ length: 12 }, (_, index) => makePlanet({ pl_name: `Example ${String(index).padStart(2, '0')}`, hostname: 'Example' }));
    const study = orbitalStudyModel(selected, siblings);
    expect(study.rows).toHaveLength(12);
    expect(study.visibleRows).toHaveLength(8);
    expect(study.hiddenRowCount).toBe(4);
  });

  it('encodes the exact world, camera, and finished template in the reopen URL', () => {
    const journey = { ...DEFAULT_JOURNEY, planetName: 'K2-18 b', view: 'planet' as const, camera: { azimuth: 0.4, elevation: -0.1 } };
    const url = exactShareUrl(journey, 'field-note', 'http://localhost:7100/?planet=old#fragment');
    expect(url).toBe('http://localhost:7100/?planet=K2-18+b&view=planet&az=0.400&el=-0.100&share=field-note');
    expect(shareFilename(makePlanet({ pl_name: 'K2-18 b' }), 'field-note')).toBe('k2-18-b-field-note.png');
  });

  it('reopens the exact story moment, canonical observer, selected time, and frame without a hash', () => {
    const journey = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'end-of-constellations' as const, storyStep: 2 as const, gaiaObserver: 'sun' as const, gaiaYearOffset: 1000, galacticFrame: true };
    const url = exactJourneyUrl(journey, 'http://localhost:7100/?view=atlas#fragment');
    expect(url).toBe('http://localhost:7100/?view=neighbourhood&story=end-of-constellations&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1');
  });

  it('reopens the exact You Are Here look-back destination without a hash or detached Share template', () => {
    const journey = { ...DEFAULT_JOURNEY, view: 'lookback' as const, story: 'you-are-here' as const, storyStep: 5 as const, planetName: 'K2-18 b' };
    const url = exactJourneyUrl(journey, 'http://localhost:7100/?view=atlas#fragment');
    expect(url).toBe('http://localhost:7100/?planet=TRAPPIST-1+e&view=lookback&story=you-are-here&storyStep=5');
  });

  it('reopens the exact Moving Sky moment with canonical selected time and retained frame', () => {
    const journey = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'the-moving-sky' as const, storyStep: 1 as const, gaiaYearOffset: 0, galacticFrame: true };
    const url = exactJourneyUrl(journey, 'http://localhost:7100/?view=atlas#fragment');
    expect(url).toBe('http://localhost:7100/?view=neighbourhood&story=the-moving-sky&storyStep=1&gaiaTime=-10000&galacticFrame=1');
  });

  it('reopens Looking Back with its canonical Barnard observer and exact selected context', () => {
    const journey = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'looking-back' as const, storyStep: 2 as const, gaiaObserver: 'sun' as const, gaiaYearOffset: 1000, galacticFrame: true };
    const url = exactJourneyUrl(journey, 'http://localhost:7100/?view=atlas#fragment');
    expect(url).toBe('http://localhost:7100/?view=neighbourhood&story=looking-back&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1');
  });

  it('reopens the exact portrait moment with its canonical world and camera', () => {
    const journey = { ...DEFAULT_JOURNEY, view: 'planet' as const, story: 'a-world-around-another-star' as const, storyStep: 2 as const, planetName: 'K2-18 b', camera: { azimuth: 0.4, elevation: -0.1 } };
    const url = exactJourneyUrl(journey, 'http://localhost:7100/?view=atlas#fragment');
    expect(url).toBe('http://localhost:7100/?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=2&az=0.400&el=-0.100');
  });

  it('provides high-resolution dimensions and stable filenames for all templates', () => {
    for (const template of ['portrait', 'field-note', 'orbital-study'] as const) {
      expect(SHARE_TEMPLATE_SPECS[template].width).toBeGreaterThanOrEqual(1800);
      expect(SHARE_TEMPLATE_SPECS[template].height).toBeGreaterThanOrEqual(1800);
      expect(shareFilename(makePlanet(), template)).toMatch(new RegExp(`-${template}\\.png$`));
    }
  });
});
