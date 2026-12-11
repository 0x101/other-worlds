import { describe, expect, it } from 'vitest';
import { DEFAULT_JOURNEY, journeySearch, parseJourney } from './urlState';

 describe('shareable URL state', () => {
  it('round-trips a selected world, filters, Observatory, and camera', () => {
    const state = {
      ...DEFAULT_JOURNEY,
      view: 'planet' as const,
      planetName: '55 Cancri e',
      filter: 'rocky' as const,
      query: '55 Cnc',
      experience: 'observatory' as const,
      evidenceOpen: true,
      camera: { azimuth: 1.25, elevation: -0.2 },
    };
    const parsed = parseJourney(journeySearch(state));
    expect(parsed).toEqual(state);
    expect(journeySearch(state)).toContain('planet=55+Cancri+e');
    expect(journeySearch(state)).toContain('mode=observatory');
  });

  it('normalizes malformed input and clamps camera without recreating designer controls', () => {
    const parsed = parseJourney('?view=unknown&filter=wrong&planet=Test+b&az=99&el=-99&mode=unknown&exp=99&comp=wrong&crop=wrong&share=wrong');
    expect(parsed.view).toBe('system');
    expect(parsed.filter).toBe('all');
    expect(parsed.camera.azimuth).toBe(Math.PI * 2);
    expect(parsed.camera.elevation).toBe(-1.2);
    expect(parsed.experience).toBe('wonder');
    expect(parsed.shareTemplate).toBeNull();
    expect(journeySearch(parsed)).not.toMatch(/exp=|comp=|crop=|studio/);
  });

  it('round-trips each finished Share template with the exact world and camera', () => {
    for (const shareTemplate of ['portrait', 'field-note', 'orbital-study'] as const) {
      const state = { ...DEFAULT_JOURNEY, view: 'planet' as const, planetName: 'K2-18 b', shareTemplate, camera: { azimuth: 0.4, elevation: -0.1 } };
      expect(parseJourney(journeySearch(state))).toEqual(state);
      expect(journeySearch(state)).toContain(`share=${shareTemplate}`);
    }
  });

  it('migrates legacy standalone Studio links to Portrait without dead designer state', () => {
    const parsed = parseJourney('?planet=K2-18+b&view=planet&mode=studio&az=0.4&el=-0.1&exp=0.85&comp=left&crop=square');
    expect(parsed).toMatchObject({ experience: 'wonder', shareTemplate: 'portrait', evidenceOpen: false });
    expect(journeySearch(parsed)).toBe('?planet=K2-18+b&view=planet&az=0.400&el=-0.100&share=portrait');
  });

  it('supports legacy evidence URLs without exposing evidence without a planet', () => {
    expect(parseJourney('?planet=Test+b&view=planet&evidence=1').experience).toBe('observatory');
    expect(parseJourney('?evidence=1').evidenceOpen).toBe(false);
    expect(journeySearch({ ...DEFAULT_JOURNEY, evidenceOpen: true })).toBe('');
  });

  it('keeps Share contextual when opened over Observatory', () => {
    const parsed = parseJourney('?planet=Test+b&view=planet&mode=observatory&share=field-note&az=0&el=0.08');
    expect(parsed.experience).toBe('observatory');
    expect(parsed.evidenceOpen).toBe(false);
    expect(parsed.shareTemplate).toBe('field-note');
  });

  it('opens at Earth and exposes Explore without turning it into the default destination', () => {
    expect(parseJourney('')).toEqual(DEFAULT_JOURNEY);
    expect(parseJourney('?view=atlas')).toMatchObject({ view: 'atlas', planetName: null });
    expect(journeySearch(parseJourney('?view=atlas'))).toBe('?view=atlas');
    expect(parseJourney('?view=lookback')).toMatchObject({ view: 'earth', planetName: null });
  });

  it('round-trips golden-path stops, look-back selection, and the route origin', () => {
    for (const view of ['solar', 'neighbourhood'] as const) {
      expect(parseJourney(journeySearch({ ...DEFAULT_JOURNEY, view }))).toEqual({ ...DEFAULT_JOURNEY, view });
    }
    const lookback = { ...DEFAULT_JOURNEY, view: 'lookback' as const, planetName: 'TRAPPIST-1 e' };
    expect(parseJourney(journeySearch(lookback))).toEqual(lookback);
    expect(journeySearch(lookback)).toContain('view=lookback');
    const fromAtlas = { ...lookback, view: 'system' as const, origin: 'atlas' as const };
    expect(parseJourney(journeySearch(fromAtlas))).toEqual(fromAtlas);
    expect(journeySearch(fromAtlas)).toContain('from=atlas');
  });

  it('round-trips only a valid explicit Solar System epoch', () => {
    const selected = { ...DEFAULT_JOURNEY, view: 'solar' as const, solarEpoch: '2027-01-02T03:04:05.006Z' };
    expect(journeySearch(selected)).toBe('?view=solar&epoch=2027-01-02T03%3A04%3A05.006Z');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?view=solar&epoch=1999-01-01T00%3A00%3A00.000Z').solarEpoch).toBe(DEFAULT_JOURNEY.solarEpoch);
    expect(parseJourney('?view=solar&epoch=invalid').solarEpoch).toBe(DEFAULT_JOURNEY.solarEpoch);
    expect(journeySearch({ ...selected, view: 'earth' })).toBe('');
  });

  it('round-trips an open ISS expedition only on Earth and fails invalid time closed to its source epoch', () => {
    const selected = { ...DEFAULT_JOURNEY, issEpoch: '2026-11-27T09:39:25.185Z' };
    expect(journeySearch(selected)).toBe('?iss=2026-11-27T09%3A39%3A25.185Z');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?iss=invalid')).toEqual({ ...DEFAULT_JOURNEY, issEpoch: '2026-11-27T09:29:25.185Z' });
    expect(parseJourney('?iss=2026-11-28T09%3A39%3A25.185Z').issEpoch).toBe('2026-11-27T09:29:25.185Z');
    expect(parseJourney('?view=solar&iss=2026-11-27T09%3A39%3A25.185Z').issEpoch).toBeNull();
    expect(journeySearch({ ...selected, view: 'solar' })).toBe('?view=solar');
  });

  it('round-trips Moon time only on Earth and keeps one Earth expedition active', () => {
    const selected = { ...DEFAULT_JOURNEY, moonEpoch: '2026-12-18T03:00:00.000Z' };
    expect(journeySearch(selected)).toBe('?moon=2026-12-18T03%3A00%3A00.000Z');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?moon=invalid')).toEqual({ ...DEFAULT_JOURNEY, moonEpoch: '2026-12-18T00:00:00.000Z' });
    expect(parseJourney('?moon=2026-12-20T00%3A00%3A00.000Z').moonEpoch).toBe('2026-12-18T00:00:00.000Z');
    expect(parseJourney('?view=solar&moon=2026-12-18T03%3A00%3A00.000Z').moonEpoch).toBeNull();
    expect(journeySearch({ ...selected, view: 'solar' })).toBe('?view=solar');
    expect(parseJourney('?iss=2026-11-27T09%3A39%3A25.185Z&moon=2026-12-18T03%3A00%3A00.000Z')).toMatchObject({ issEpoch: '2026-11-27T09:39:25.185Z', moonEpoch: null });
    expect(journeySearch({ ...selected, issEpoch: '2026-11-27T09:39:25.185Z' })).toBe('?iss=2026-11-27T09%3A39%3A25.185Z');
  });

  it('round-trips Gaia selected Julian-year offsets only in the neighbourhood', () => {
    const selected = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, gaiaYearOffset: -2500 };
    expect(journeySearch(selected)).toBe('?view=neighbourhood&gaiaTime=-2500');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?view=neighbourhood&gaiaTime=1000').gaiaYearOffset).toBe(1000);
    for (const invalid of ['invalid', '1.5', '+1000', '10001']) expect(parseJourney(`?view=neighbourhood&gaiaTime=${invalid}`).gaiaYearOffset).toBe(0);
    expect(parseJourney('?view=neighbourhood&gaiaTime=invalid')).toEqual({ ...DEFAULT_JOURNEY, view: 'neighbourhood' });
    expect(parseJourney('?view=solar&gaiaTime=1000').gaiaYearOffset).toBe(0);
    expect(journeySearch({ ...selected, view: 'solar' })).toBe('?view=solar');
    expect(journeySearch({ ...selected, gaiaYearOffset: 0 })).toBe('?view=neighbourhood');
  });

  it('round-trips the bounded Gaia observer with selected time and fails other observers closed', () => {
    const selected = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, gaiaYearOffset: 1000, gaiaObserver: 'barnard' as const };
    expect(journeySearch(selected)).toBe('?view=neighbourhood&gaiaTime=1000&gaiaObserver=barnard');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?view=neighbourhood&gaiaObserver=barnard').gaiaObserver).toBe('barnard');
    for (const invalid of ['Barnard', 'earth', '4472832130942575872', 'invalid']) expect(parseJourney(`?view=neighbourhood&gaiaObserver=${invalid}`).gaiaObserver).toBe('sun');
    expect(parseJourney('?view=solar&gaiaObserver=barnard').gaiaObserver).toBe('sun');
    expect(journeySearch({ ...selected, view: 'solar' })).toBe('?view=solar');
    expect(journeySearch({ ...selected, gaiaObserver: 'sun' })).toBe('?view=neighbourhood&gaiaTime=1000');
  });

  it('round-trips the derived Galactic frame overlay only in the neighbourhood and fails closed', () => {
    const selected = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, galacticFrame: true };
    expect(journeySearch(selected)).toBe('?view=neighbourhood&galacticFrame=1');
    expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(parseJourney('?view=neighbourhood&galacticFrame=1').galacticFrame).toBe(true);
    for (const invalid of ['0', 'true', 'yes', ' 1', '01']) expect(parseJourney(`?view=neighbourhood&galacticFrame=${encodeURIComponent(invalid)}`).galacticFrame).toBe(false);
    expect(parseJourney('?view=neighbourhood').galacticFrame).toBe(false);
    expect(parseJourney('?view=solar&galacticFrame=1').galacticFrame).toBe(false);
    expect(journeySearch({ ...selected, view: 'solar' })).toBe('?view=solar');
    expect(journeySearch({ ...selected, galacticFrame: false })).toBe('?view=neighbourhood');
  });

  it('round-trips all three story moments with exact selected time and frame', () => {
    for (const storyStep of [1, 2, 3] as const) {
      const selected = { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'end-of-constellations' as const, storyStep, gaiaYearOffset: 1000, gaiaObserver: storyStep === 2 ? 'barnard' as const : 'sun' as const, galacticFrame: true };
      expect(parseJourney(journeySearch(selected))).toEqual(selected);
      expect(journeySearch(selected)).toContain(`story=end-of-constellations&storyStep=${storyStep}`);
      expect(journeySearch(selected)).toContain('gaiaTime=1000');
      expect(journeySearch(selected)).toContain('galacticFrame=1');
    }
  });

  it('defaults an omitted story step and fails malformed or misplaced story state closed', () => {
    expect(parseJourney('?view=neighbourhood&story=end-of-constellations')).toMatchObject({ story: 'end-of-constellations', storyStep: 1, gaiaObserver: 'sun' });
    for (const search of [
      '?view=neighbourhood&story=end-of-constellations&storyStep=',
      '?view=neighbourhood&story=end-of-constellations&storyStep=0',
      '?view=neighbourhood&story=end-of-constellations&storyStep=4',
      '?view=neighbourhood&story=end-of-constellations&storyStep=01',
      '?view=neighbourhood&story=unknown&storyStep=2',
      '?view=neighbourhood&storyStep=2',
      '?view=solar&story=end-of-constellations&storyStep=2',
    ]) expect(parseJourney(search)).toMatchObject({ story: null, storyStep: null });
  });

  it('makes the canonical observer agree with each serialized story moment', () => {
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'neighbourhood', story: 'end-of-constellations', storyStep: 2, gaiaObserver: 'sun' })).toBe('?view=neighbourhood&story=end-of-constellations&storyStep=2&gaiaObserver=barnard');
    expect(parseJourney('?view=neighbourhood&story=end-of-constellations&storyStep=2&gaiaObserver=sun')).toMatchObject({ storyStep: 2, gaiaObserver: 'barnard' });
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'neighbourhood', story: 'end-of-constellations', storyStep: 3, gaiaObserver: 'barnard' })).toBe('?view=neighbourhood&story=end-of-constellations&storyStep=3');
    expect(parseJourney('?view=neighbourhood&story=end-of-constellations&storyStep=3&gaiaObserver=barnard')).toMatchObject({ storyStep: 3, gaiaObserver: 'sun' });
  });

  it('round-trips every You Are Here place with applicable selected context', () => {
    const moments = [
      { ...DEFAULT_JOURNEY, story: 'you-are-here' as const, storyStep: 1 as const },
      { ...DEFAULT_JOURNEY, view: 'solar' as const, story: 'you-are-here' as const, storyStep: 2 as const, solarEpoch: '2027-01-02T03:04:05.006Z' },
      { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'you-are-here' as const, storyStep: 3 as const, gaiaYearOffset: 1000, galacticFrame: true },
      { ...DEFAULT_JOURNEY, view: 'system' as const, story: 'you-are-here' as const, storyStep: 4 as const, planetName: 'TRAPPIST-1 e' },
      { ...DEFAULT_JOURNEY, view: 'lookback' as const, story: 'you-are-here' as const, storyStep: 5 as const, planetName: 'TRAPPIST-1 e' },
    ];
    for (const selected of moments) expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(journeySearch(moments[0])).toBe('?story=you-are-here&storyStep=1');
    expect(journeySearch(moments[1])).toBe('?view=solar&story=you-are-here&storyStep=2&epoch=2027-01-02T03%3A04%3A05.006Z');
    expect(journeySearch(moments[2])).toBe('?view=neighbourhood&story=you-are-here&storyStep=3&gaiaTime=1000&galacticFrame=1');
    expect(journeySearch(moments[3])).toBe('?planet=TRAPPIST-1+e&view=system&story=you-are-here&storyStep=4');
    expect(journeySearch(moments[4])).toBe('?planet=TRAPPIST-1+e&view=lookback&story=you-are-here&storyStep=5');
  });

  it('canonicalizes the You Are Here destination and Sun observer instead of trusting contradictions', () => {
    expect(parseJourney('?planet=K2-18+b&view=system&story=you-are-here&storyStep=4')).toMatchObject({ view: 'system', story: 'you-are-here', storyStep: 4, planetName: 'TRAPPIST-1 e' });
    expect(parseJourney('?view=lookback&story=you-are-here&storyStep=5')).toMatchObject({ view: 'lookback', planetName: 'TRAPPIST-1 e' });
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'system', story: 'you-are-here', storyStep: 4, planetName: 'K2-18 b', origin: 'atlas' })).toBe('?planet=TRAPPIST-1+e&view=system&story=you-are-here&storyStep=4');
    expect(parseJourney('?view=neighbourhood&story=you-are-here&storyStep=3&gaiaObserver=barnard')).toMatchObject({ storyStep: 3, gaiaObserver: 'sun' });
  });

  it('defaults the You Are Here opening and fails malformed or misplaced story state closed', () => {
    expect(parseJourney('?story=you-are-here')).toMatchObject({ view: 'earth', story: 'you-are-here', storyStep: 1, planetName: null });
    for (const search of [
      '?view=earth&story=you-are-here&storyStep=2',
      '?view=solar&story=you-are-here&storyStep=6',
      '?view=neighbourhood&story=you-are-here&storyStep=03',
      '?view=system&story=you-are-here&storyStep=4&storyStep=5',
      '?view=lookback&story=unknown&storyStep=5',
    ]) expect(parseJourney(search).story).toBeNull();
  });
});


describe('The Moving Sky URL state', () => {
  it('round-trips three canonical selected-time moments from the Sun', () => {
    const moments = [
      { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'the-moving-sky' as const, storyStep: 1 as const, gaiaYearOffset: -10000 },
      { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'the-moving-sky' as const, storyStep: 2 as const, gaiaYearOffset: 0 },
      { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'the-moving-sky' as const, storyStep: 3 as const, gaiaYearOffset: 10000, galacticFrame: true },
    ];
    for (const selected of moments) expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(journeySearch(moments[0])).toBe('?view=neighbourhood&story=the-moving-sky&storyStep=1&gaiaTime=-10000');
    expect(journeySearch(moments[1])).toBe('?view=neighbourhood&story=the-moving-sky&storyStep=2');
    expect(journeySearch(moments[2])).toBe('?view=neighbourhood&story=the-moving-sky&storyStep=3&gaiaTime=10000&galacticFrame=1');
  });

  it('canonicalizes contradictory time and observer input instead of trusting it', () => {
    expect(parseJourney('?view=neighbourhood&story=the-moving-sky&storyStep=1&gaiaTime=0&gaiaObserver=barnard')).toMatchObject({ storyStep: 1, gaiaYearOffset: -10000, gaiaObserver: 'sun' });
    expect(parseJourney('?view=neighbourhood&story=the-moving-sky&storyStep=2&gaiaTime=10000')).toMatchObject({ storyStep: 2, gaiaYearOffset: 0 });
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'neighbourhood', story: 'the-moving-sky', storyStep: 3, gaiaYearOffset: -10000 })).toBe('?view=neighbourhood&story=the-moving-sky&storyStep=3&gaiaTime=10000');
    expect(parseJourney('?view=neighbourhood&story=the-moving-sky')).toMatchObject({ storyStep: 1, gaiaYearOffset: -10000 });
  });

  it('fails malformed, duplicate, and misplaced Moving Sky state closed', () => {
    for (const search of [
      '?view=neighbourhood&story=the-moving-sky&storyStep=0',
      '?view=neighbourhood&story=the-moving-sky&storyStep=4',
      '?view=neighbourhood&story=the-moving-sky&storyStep=01',
      '?view=neighbourhood&story=the-moving-sky&storyStep=2&storyStep=3',
      '?view=solar&story=the-moving-sky&storyStep=2',
      '?story=the-moving-sky&storyStep=1',
      '?view=neighbourhood&story=The-Moving-Sky&storyStep=2',
    ]) expect(parseJourney(search).story).toBeNull();
  });
});


describe('Looking Back URL state', () => {
  it('round-trips Earth, exact Barnard observer context, and the canonical TRAPPIST-1 look-back', () => {
    const moments = [
      { ...DEFAULT_JOURNEY, story: 'looking-back' as const, storyStep: 1 as const },
      { ...DEFAULT_JOURNEY, view: 'neighbourhood' as const, story: 'looking-back' as const, storyStep: 2 as const, gaiaObserver: 'barnard' as const, gaiaYearOffset: 1000, galacticFrame: true },
      { ...DEFAULT_JOURNEY, view: 'lookback' as const, story: 'looking-back' as const, storyStep: 3 as const, planetName: 'TRAPPIST-1 e' },
    ];
    for (const selected of moments) expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(journeySearch(moments[0])).toBe('?story=looking-back&storyStep=1');
    expect(journeySearch(moments[1])).toBe('?view=neighbourhood&story=looking-back&storyStep=2&gaiaTime=1000&gaiaObserver=barnard&galacticFrame=1');
    expect(journeySearch(moments[2])).toBe('?planet=TRAPPIST-1+e&view=lookback&story=looking-back&storyStep=3');
  });

  it('canonicalizes the observer and destination instead of trusting contradictory input', () => {
    expect(parseJourney('?story=looking-back')).toMatchObject({ view: 'earth', story: 'looking-back', storyStep: 1, planetName: null });
    expect(parseJourney('?view=neighbourhood&story=looking-back&storyStep=2&gaiaObserver=sun')).toMatchObject({ storyStep: 2, gaiaObserver: 'barnard' });
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'neighbourhood', story: 'looking-back', storyStep: 2, gaiaObserver: 'sun' })).toBe('?view=neighbourhood&story=looking-back&storyStep=2&gaiaObserver=barnard');
    expect(parseJourney('?planet=K2-18+b&view=lookback&story=looking-back&storyStep=3')).toMatchObject({ storyStep: 3, planetName: 'TRAPPIST-1 e' });
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'lookback', story: 'looking-back', storyStep: 3, planetName: 'K2-18 b', origin: 'atlas', shareTemplate: 'portrait' })).toBe('?planet=TRAPPIST-1+e&view=lookback&story=looking-back&storyStep=3');
  });

  it('fails malformed, duplicate, and misplaced Looking Back state closed', () => {
    for (const search of [
      '?story=looking-back&storyStep=0',
      '?planet=TRAPPIST-1+e&view=lookback&story=looking-back&storyStep=4',
      '?view=neighbourhood&story=looking-back&storyStep=02',
      '?view=neighbourhood&story=looking-back&storyStep=2&storyStep=3',
      '?view=solar&story=looking-back&storyStep=2',
      '?view=neighbourhood&story=looking-back&storyStep=1',
      '?view=neighbourhood&story=Looking-Back&storyStep=2',
    ]) expect(parseJourney(search).story).toBeNull();
  });
});


describe('A World Around Another Star URL state', () => {
  it('round-trips all three canonical places and the exact portrait camera', () => {
    const moments = [
      { ...DEFAULT_JOURNEY, view: 'system' as const, story: 'a-world-around-another-star' as const, storyStep: 1 as const, planetName: 'TRAPPIST-1 e' },
      { ...DEFAULT_JOURNEY, view: 'planet' as const, story: 'a-world-around-another-star' as const, storyStep: 2 as const, planetName: 'TRAPPIST-1 e', camera: { azimuth: 0.4, elevation: -0.1 } },
      { ...DEFAULT_JOURNEY, view: 'lookback' as const, story: 'a-world-around-another-star' as const, storyStep: 3 as const, planetName: 'TRAPPIST-1 e' },
    ];
    for (const selected of moments) expect(parseJourney(journeySearch(selected))).toEqual(selected);
    expect(journeySearch(moments[0])).toBe('?planet=TRAPPIST-1+e&view=system&story=a-world-around-another-star&storyStep=1');
    expect(journeySearch(moments[1])).toBe('?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=2&az=0.400&el=-0.100');
    expect(journeySearch(moments[2])).toBe('?planet=TRAPPIST-1+e&view=lookback&story=a-world-around-another-star&storyStep=3');
  });

  it('canonicalizes the destination and fails malformed or misplaced story state closed', () => {
    expect(parseJourney('?planet=K2-18+b&view=system&story=a-world-around-another-star')).toMatchObject({ story: 'a-world-around-another-star', storyStep: 1, planetName: 'TRAPPIST-1 e' });
    const portrait = parseJourney('?planet=K2-18+b&view=planet&story=a-world-around-another-star&storyStep=2&mode=observatory&evidence=1&share=portrait');
    expect(portrait).toMatchObject({ story: 'a-world-around-another-star', storyStep: 2, planetName: 'TRAPPIST-1 e', experience: 'wonder', evidenceOpen: false, shareTemplate: null });
    expect(journeySearch(portrait)).toBe('?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=2&az=0.000&el=0.080');
    expect(journeySearch({ ...DEFAULT_JOURNEY, view: 'lookback', story: 'a-world-around-another-star', storyStep: 3, planetName: 'K2-18 b', origin: 'atlas', shareTemplate: 'portrait' })).toBe('?planet=TRAPPIST-1+e&view=lookback&story=a-world-around-another-star&storyStep=3');
    for (const search of [
      '?planet=TRAPPIST-1+e&view=system&story=a-world-around-another-star&storyStep=0',
      '?planet=TRAPPIST-1+e&view=lookback&story=a-world-around-another-star&storyStep=4',
      '?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=02',
      '?planet=TRAPPIST-1+e&view=system&story=a-world-around-another-star&storyStep=2',
      '?story=a-world-around-another-star&storyStep=1',
      '?planet=TRAPPIST-1+e&view=planet&story=a-world-around-another-star&storyStep=2&storyStep=3',
    ]) expect(parseJourney(search).story).toBeNull();
  });
});
