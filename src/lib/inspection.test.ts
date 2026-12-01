import { describe, expect, it } from 'vitest';
import { GAIA_BY_ID } from './gaia';
import { gaiaInspection, hostInspection, nearestPointInspection, placeInspectionTooltip, planetInspection, solarInspection } from './inspection';
import { makePlanet } from '../test/fixtures';

describe('object inspection identity and truth labels', () => {
  it('distinguishes Solar model geometry and home without implying physical camera altitude', () => {
    expect(solarInspection('Earth', 0.987654).detail).toBe('You are here · 0.988 au heliocentric · derived selected-epoch model');
    expect(solarInspection('Sun', null).detail).toBe('Our star · Solar model origin');
    expect(solarInspection('Sun', null).actionable).toBe(false);
    expect(solarInspection('Mars', 1.52).actionable).toBe(true);
  });

  it('keeps archive planets and independent NASA hosts selectable with concise context', () => {
    const planet = makePlanet({ pl_name: 'Example b', hostname: 'Example', sy_dist: 12.3456 });
    expect(planetInspection(planet)).toMatchObject({ key: 'planet:Example b', actionable: true, planet });
    expect(planetInspection(planet).detail).toContain('illustrative phase');
    expect(hostInspection(planet, 3)).toMatchObject({ key: 'host:Example', actionable: true, planet });
    expect(hostInspection(planet, 3).detail).toBe('NASA host · 12.35 pc from Earth · 3 catalogued worlds');
  });

  it('preserves exact string Gaia IDs in both non-aggregate point tiers', () => {
    const star = GAIA_BY_ID.get('4472832130942575872')!;
    const full = gaiaInspection(star, 'full', 'sun');
    const reduced = gaiaInspection(star, 'reduced', 'barnard');
    expect(full.sourceId).toBe('4472832130942575872');
    expect(full.key).toBe('gaia:4472832130942575872');
    expect(full.detail).toContain('1.83 pc J2016.0 geometric median');
    expect(reduced).toMatchObject({ sourceId: '4472832130942575872', tier: 'reduced' });
    expect(reduced.detail).toContain('derived Barnard-centred geometry');
  });
});

describe('overlapping point inspection', () => {
  it('chooses the closest point to the pointer rather than the closest to the camera', () => {
    expect(nearestPointInspection([
      { target: 'nearer-in-depth', distanceToRay: 0.3, cameraDistance: 10 },
      { target: 'under-pointer', distanceToRay: 0.01, cameraDistance: 30 },
    ])).toBe('under-pointer');
  });

  it('uses camera depth only for exact pointer-distance ties and rejects invalid hits', () => {
    expect(nearestPointInspection([
      { target: 'far', distanceToRay: 0.1, cameraDistance: 30 },
      { target: 'invalid', distanceToRay: Number.POSITIVE_INFINITY, cameraDistance: 1 },
      { target: 'near', distanceToRay: 0.1, cameraDistance: 10 },
    ])).toBe('near');
    expect(nearestPointInspection([])).toBeNull();
  });
});

describe('collision-aware inspection labels', () => {
  const frame = { left: 400, top: 100, right: 1400, bottom: 800 };

  it('prefers the nearest unobstructed right-hand placement', () => {
    expect(placeInspectionTooltip({ x: 800, y: 400 }, { width: 240, height: 70 }, frame)).toEqual({ left: 814, top: 365, alignment: 'right' });
  });

  it('moves away from a narrative obstacle and remains inside the usable frame', () => {
    const placement = placeInspectionTooltip(
      { x: 800, y: 400 },
      { width: 240, height: 70 },
      frame,
      [{ left: 790, top: 320, right: 1100, bottom: 480 }],
    );
    expect(placement.alignment).toBe('left');
    expect(placement.left + 240).toBeLessThanOrEqual(790);
    expect(placement.left).toBeGreaterThanOrEqual(frame.left);
    expect(placement.top).toBeGreaterThanOrEqual(frame.top);
    expect(placement.top + 70).toBeLessThanOrEqual(frame.bottom);
  });

  it('clamps edge labels to narrow viewports instead of overflowing', () => {
    const placement = placeInspectionTooltip(
      { x: 370, y: 790 },
      { width: 280, height: 76 },
      { left: 12, top: 240, right: 363, bottom: 700 },
    );
    expect(placement.left).toBe(83);
    expect(placement.top).toBe(624);
  });
});
