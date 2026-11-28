import { describe, expect, it } from 'vitest';
import {
  BARNARD_SOURCE_ID,
  GAIA_BY_ID,
  GAIA_REFERENCE_SOURCE_IDS,
  gaiaDisplayRadius,
  gaiaObserverViewAt,
  gaiaReferencePatternAt,
  gaiaStateAt,
  gaiaSunViewAt,
  normalizeGaiaObserver,
} from './gaia';

function expectVectorClose(actual: { x: number; y: number; z: number }, expected: number[]) {
  expect(actual.x).toBeCloseTo(expected[0], 10);
  expect(actual.y).toBeCloseTo(expected[1], 10);
  expect(actual.z).toBeCloseTo(expected[2], 10);
}

describe('Gaia observer-relative constellation deformation', () => {
  it('fails closed to the Sun except for the exact bounded Barnard observer token', () => {
    expect(normalizeGaiaObserver(null)).toBe('sun');
    expect(normalizeGaiaObserver('barnard')).toBe('barnard');
    for (const invalid of ['', 'Barnard', 'earth', '4472832130942575872', 'invalid']) expect(normalizeGaiaObserver(invalid)).toBe('sun');
  });

  it('preserves every selected-time Sun-view value and the fixed reference-distance display', () => {
    const star = GAIA_BY_ID.get(GAIA_REFERENCE_SOURCE_IDS[0])!;
    const original = gaiaStateAt(star, 1000);
    const view = gaiaObserverViewAt(star, 1000, 'sun');
    expect(view).toMatchObject({
      sourceId: star.source_id,
      observer: 'sun',
      yearOffset: 1000,
      ra: original.ra,
      dec: original.dec,
      relativePositionPc: original.positionPc,
      observerDistancePc: original.distancePc,
      displayPosition: original.displayPosition,
      heliocentric: original,
    });
  });

  it('subtracts the selected-time Barnard vector and derives a new distance without a new interval', () => {
    const star = GAIA_BY_ID.get(GAIA_REFERENCE_SOURCE_IDS[0])!;
    const observer = GAIA_BY_ID.get(BARNARD_SOURCE_ID)!;
    const sourceState = gaiaStateAt(star, 1000);
    const observerState = gaiaStateAt(observer, 1000);
    const expected = [
      sourceState.positionPc.x - observerState.positionPc.x,
      sourceState.positionPc.y - observerState.positionPc.y,
      sourceState.positionPc.z - observerState.positionPc.z,
    ];
    const view = gaiaObserverViewAt(star, 1000, 'barnard');
    expectVectorClose(view.relativePositionPc, expected);
    expect(view.observerDistancePc).toBeCloseTo(Math.hypot(...expected), 10);
    expect(Math.hypot(view.displayPosition.x, view.displayPosition.y, view.displayPosition.z)).toBeCloseTo(gaiaDisplayRadius(view.observerDistancePc), 10);
    expect(view.displayPosition).not.toEqual(sourceState.displayPosition);
    expect(view.heliocentric).toEqual(sourceState);
    expect(star.r_lo_geo).toBeLessThan(star.r_med_geo);
    expect(star.r_hi_geo).toBeGreaterThan(star.r_med_geo);
    expect(() => gaiaObserverViewAt(observer, 1000, 'barnard')).toThrow(/no sky direction from itself/);
  });

  it('places home opposite the selected-time observer vector, never at a fabricated fixed direction', () => {
    const observer = GAIA_BY_ID.get(BARNARD_SOURCE_ID)!;
    const observerState = gaiaStateAt(observer, -2500);
    const home = gaiaSunViewAt(-2500, 'barnard')!;
    expectVectorClose(home.relativePositionPc, [-observerState.positionPc.x, -observerState.positionPc.y, -observerState.positionPc.z]);
    expect(home.observerDistancePc).toBeCloseTo(observerState.distancePc, 10);
    expect(Math.hypot(home.displayPosition.x, home.displayPosition.y, home.displayPosition.z)).toBeCloseTo(gaiaDisplayRadius(observerState.distancePc), 10);
    expect(gaiaSunViewAt(-2500, 'sun')).toBeNull();
  });

  it('uses six distinct retained non-observer sources and visibly redraws the same application-only thread', () => {
    expect(GAIA_REFERENCE_SOURCE_IDS).toHaveLength(6);
    expect(new Set(GAIA_REFERENCE_SOURCE_IDS).size).toBe(6);
    expect(GAIA_REFERENCE_SOURCE_IDS).not.toContain(BARNARD_SOURCE_ID);
    for (const id of GAIA_REFERENCE_SOURCE_IDS) expect(GAIA_BY_ID.has(id)).toBe(true);
    const fromSun = gaiaReferencePatternAt(0, 'sun');
    const fromBarnard = gaiaReferencePatternAt(0, 'barnard');
    expect(fromSun.map((view) => view.sourceId)).toEqual(GAIA_REFERENCE_SOURCE_IDS);
    expect(fromBarnard.map((view) => view.sourceId)).toEqual(GAIA_REFERENCE_SOURCE_IDS);
    expect(fromBarnard.some((view, index) => Math.hypot(
      view.displayPosition.x - fromSun[index].displayPosition.x,
      view.displayPosition.y - fromSun[index].displayPosition.y,
      view.displayPosition.z - fromSun[index].displayPosition.z,
    ) > 0.01)).toBe(true);
  });
});
