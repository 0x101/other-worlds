import { describe, expect, it } from 'vitest';
import manifest from '../data/gaia-survey-context.json';
import { GAIA_BY_ID, GAIA_NEIGHBOURHOOD, gaiaStateAt } from './gaia';
import { icrsToGalactic } from './galactic';
import { GAIA_SURVEY_CONTEXT, GAIA_SURVEY_POINTS, galacticHammerPixel, parseGaiaSurveyContext } from './gaiaSurvey';

describe('Gaia survey context', () => {
  it('pins the licensed source image and the retained reference-selection contract', () => {
    expect(GAIA_SURVEY_CONTEXT.status).toBe('DERIVED');
    expect(GAIA_SURVEY_CONTEXT.image).toMatchObject({ width: 1500, height: 750, bytes: 146616, credit: 'ESA/Gaia/DPAC', license: 'CC BY-SA 3.0 IGO', projection: 'Hammer', coordinateFrame: 'Galactic' });
    expect(GAIA_SURVEY_CONTEXT.image.sha256).toBe('bb68b93812afd4493b4eac8cf4f328813db74583636d2580b347dc56454cbba9');
    expect(GAIA_SURVEY_CONTEXT.selection).toMatchObject({ rowCount: 384, referenceEpoch: 'J2016.0', timeScale: 'TCB', observer: 'Sun', skyRegionFilter: 'NONE' });
    expect(parseGaiaSurveyContext(manifest)).toEqual(GAIA_SURVEY_CONTEXT);
    expect(() => parseGaiaSurveyContext({ ...manifest, image: { ...manifest.image, license: 'unknown' } })).toThrow(/license/);
    expect(() => parseGaiaSurveyContext({ ...manifest, selection: { ...manifest.selection, rowCount: 383 } })).toThrow(/detached/);
  });

  it('registers the Hammer projection with the centre, poles, longitude direction, and named source-map features', () => {
    expect(galacticHammerPixel(0, 0)).toEqual({ x: 750, y: 375 });
    expect(galacticHammerPixel(0, 90)).toEqual({ x: 750, y: 0 });
    expect(galacticHammerPixel(0, -90)).toEqual({ x: 750, y: 750 });
    expect(galacticHammerPixel(180, 0).x).toBeCloseTo(1500, 10);
    expect(galacticHammerPixel(90, 0).x).toBeLessThan(750);
    expect(galacticHammerPixel(270, 0).x).toBeGreaterThan(750);
    // ESA locates the Magellanic Clouds lower right and M31 lower left.
    const lmc = galacticHammerPixel(280.465, -32.888);
    const m31 = galacticHammerPixel(121.174, -21.573);
    expect(lmc.x).toBeGreaterThan(750);
    expect(lmc.y).toBeGreaterThan(375);
    expect(m31.x).toBeLessThan(750);
    expect(m31.y).toBeGreaterThan(375);
    for (const invalid of [[-1, 0], [360, 0], [0, 91], [Number.NaN, 0]]) expect(() => galacticHammerPixel(invalid[0], invalid[1])).toThrow();
  });

  it('draws every exact retained source once, inside the map, without distance or aggregate encodings', () => {
    expect(GAIA_SURVEY_POINTS).toHaveLength(GAIA_NEIGHBOURHOOD.rowCount);
    expect(new Set(GAIA_SURVEY_POINTS.map((point) => point.sourceId))).toEqual(new Set(GAIA_NEIGHBOURHOOD.stars.map((star) => star.source_id)));
    for (const point of GAIA_SURVEY_POINTS) {
      expect(point.sourceId).toMatch(/^\d+$/);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(1500);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(750);
      expect(Object.keys(point).sort()).toEqual(['b', 'l', 'sourceId', 'x', 'y']);
    }
  });

  it('keeps Barnard and every other point at J2016.0 rather than following selected-time scene controls', () => {
    const barnard = GAIA_BY_ID.get(GAIA_NEIGHBOURHOOD.observerModel.barnardSourceId)!;
    const point = GAIA_SURVEY_POINTS.find((candidate) => candidate.sourceId === barnard.source_id)!;
    const reference = icrsToGalactic(barnard.ra, barnard.dec);
    const moved = gaiaStateAt(barnard, 1000);
    const movedGalactic = icrsToGalactic(moved.ra, moved.dec);
    expect(point.l).toBe(reference.l);
    expect(point.b).toBe(reference.b);
    expect(Math.abs(point.l - movedGalactic.l)).toBeGreaterThan(0.01);
    expect(Math.abs(point.b - movedGalactic.b)).toBeGreaterThan(0.01);
  });
});
