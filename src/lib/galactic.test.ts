import { describe, expect, it } from 'vitest';
import { GAIA_BY_ID, GAIA_NEIGHBOURHOOD, gaiaDisplayRadius } from './gaia';
import {
  GALACTIC_CENTRE_DISPLAY,
  GALACTIC_CENTRE_ICRS,
  GALACTIC_FRAME,
  GALACTIC_GUIDE_RADIUS,
  GALACTIC_PLANE_SEGMENTS,
  ICRS_TO_GALACTIC_MATRIX,
  galacticPlaneDisplayCircle,
  galacticToIcrs,
  icrsToGalactic,
  normalizeGalacticFrame,
  parseGalacticFrame,
} from './galactic';
import manifest from '../data/galactic-frame.json';

const DEG_TO_RAD = Math.PI / 180;

// Murray (1989) eq. 33 as printed by kapteyn.celestial: standard equatorial
// J2000 Cartesian → Galactic Cartesian, computed with the precise-angle
// convention (NGP 192.85948121°, +27.12825118°; NCP Galactic longitude
// 122.93191857°). Independent of this application's from-angles construction.
const MURRAY_EQ33 = [
  [-0.054875539396, -0.873437104728, -0.48383499177],
  [0.494109453628, -0.444829594298, 0.7469822487],
  [-0.867666135683, -0.198076389613, 0.455983794521],
];

describe('IAU Galactic frame contract', () => {
  it('recomputes the rotation from the canonical angles and matches the published Murray matrix within the measured convention delta', () => {
    const deltas = ICRS_TO_GALACTIC_MATRIX.flatMap((row, i) => row.map((value, j) => Math.abs(value - MURRAY_EQ33[i][j])));
    const maxDelta = Math.max(...deltas);
    // Measured this run: 3.57e-8 (0.0074 arcsec) — the canonical-angle vs
    // precise-angle convention delta recorded in D037, never silently absorbed.
    expect(maxDelta).toBeGreaterThan(1e-9);
    expect(maxDelta).toBeLessThan(1e-7);
  });

  it('keeps the definitional anchors exact: NGP at b = +90, ascending node at l = 32.93192° on the equator, centre at (0, 0)', () => {
    const ngp = icrsToGalactic(192.85948, 27.12825);
    expect(ngp.b).toBeCloseTo(90, 9);
    const node = icrsToGalactic(282.85948, 0);
    expect(node.l).toBeCloseTo(32.93192, 9);
    expect(Math.abs(node.b)).toBeLessThan(1e-9);
    const centre = icrsToGalactic(GALACTIC_CENTRE_ICRS.ra, GALACTIC_CENTRE_ICRS.dec);
    expect(centre.l).toBeCloseTo(0, 9);
    expect(Math.abs(centre.b)).toBeLessThan(1e-9);
  });

  it('places the Sun-defined centre direction at the known Sgr A* ICRS direction', () => {
    expect(Math.abs(GALACTIC_CENTRE_ICRS.ra - 266.405)).toBeLessThan(1e-3);
    expect(Math.abs(GALACTIC_CENTRE_ICRS.dec - -28.936)).toBeLessThan(1e-3);
  });

  it('matches published Galactic coordinates for known bright stars', () => {
    // J2000 ICRS anchors from the published literature.
    const barnardJ2000 = icrsToGalactic(269.45207537, 4.69341646);
    expect(Math.abs(barnardJ2000.l - 31.01)).toBeLessThan(0.01);
    expect(Math.abs(barnardJ2000.b - 14.06)).toBeLessThan(0.01);
    const vega = icrsToGalactic(279.234734, 38.783688);
    expect(Math.abs(vega.l - 67.45)).toBeLessThan(0.01);
    expect(Math.abs(vega.b - 19.24)).toBeLessThan(0.01);
    // The retained catalogue is J2016.0: Barnard's large measured proper
    // motion legitimately shifts its Galactic direction ~0.05° from J2000.
    const barnard = GAIA_BY_ID.get(GAIA_NEIGHBOURHOOD.observerModel.barnardSourceId)!;
    const shifted = icrsToGalactic(barnard.ra, barnard.dec);
    expect(Math.abs(shifted.l - 31.04941795793974)).toBeLessThan(1e-9);
    expect(Math.abs(shifted.b - 14.086603668023775)).toBeLessThan(1e-9);
  });

  it('round-trips ICRS and Galactic directions to 1e-10 degrees', () => {
    for (const ra of [0, 12.7, 120.4, 192.85948, 266.405, 359.9]) {
      for (const dec of [-89.9, -28.936, 0, 27.12825, 89.9]) {
        const { l, b } = icrsToGalactic(ra, dec);
        const back = galacticToIcrs(l, b);
        const before = [Math.cos(dec * DEG_TO_RAD) * Math.cos(ra * DEG_TO_RAD), Math.cos(dec * DEG_TO_RAD) * Math.sin(ra * DEG_TO_RAD), Math.sin(dec * DEG_TO_RAD)];
        const after = [Math.cos(back.dec * DEG_TO_RAD) * Math.cos(back.ra * DEG_TO_RAD), Math.cos(back.dec * DEG_TO_RAD) * Math.sin(back.ra * DEG_TO_RAD), Math.sin(back.dec * DEG_TO_RAD)];
        expect(before.every((value, index) => Math.abs(value - after[index]) < 1e-10)).toBe(true);
      }
    }
  });

  it('draws the b = 0 plane guide as a constant-radius direction circle that starts at the centre direction', () => {
    const circle = galacticPlaneDisplayCircle();
    expect(circle).toHaveLength(GALACTIC_PLANE_SEGMENTS);
    for (const point of circle) {
      expect(Math.abs(Math.hypot(point.x, point.y, point.z) - GALACTIC_GUIDE_RADIUS)).toBeLessThan(1e-9);
      // Display axes map (x, y, z) = (cos δ cos α, sin δ, cos δ sin α) · r.
      const ra = ((Math.atan2(point.z, point.x) / DEG_TO_RAD) + 360) % 360;
      const dec = Math.asin(Math.max(-1, Math.min(1, point.y / GALACTIC_GUIDE_RADIUS))) / DEG_TO_RAD;
      expect(Math.abs(icrsToGalactic(ra, dec).b)).toBeLessThan(1e-9);
    }
    expect(Math.abs(circle[0].x - GALACTIC_CENTRE_DISPLAY.x)).toBeLessThan(1e-9);
    expect(Math.abs(circle[0].y - GALACTIC_CENTRE_DISPLAY.y)).toBeLessThan(1e-9);
    expect(Math.abs(circle[0].z - GALACTIC_CENTRE_DISPLAY.z)).toBeLessThan(1e-9);
  });

  it('encloses the bounded retained catalogue with the declared display guide radius', () => {
    const expected = Math.max(...GAIA_NEIGHBOURHOOD.stars.map((star) => gaiaDisplayRadius(star.r_med_geo))) + 2;
    expect(GALACTIC_GUIDE_RADIUS).toBe(expected);
    expect(GALACTIC_GUIDE_RADIUS).toBeGreaterThan(20);
    expect(GALACTIC_GUIDE_RADIUS).toBeLessThan(30);
  });

  it('fails exact-link state closed: only the literal galacticFrame=1 shows the overlay', () => {
    expect(normalizeGalacticFrame('1')).toBe(true);
    for (const value of [null, '', '0', 'true', 'yes', ' 1', '1 ', '01']) expect(normalizeGalacticFrame(value)).toBe(false);
  });

  it('validates the pinned manifest and its self-consistency anchor', () => {
    expect(GALACTIC_FRAME.schema).toBe('other-worlds/galactic-frame-v1');
    expect(GALACTIC_FRAME.status).toBe('DERIVED');
    expect(GALACTIC_FRAME.centre.distancePc).toBe(8178);
    expect(GALACTIC_FRAME.centre.distanceStatus).toBe('MEASURED');
    expect(GALACTIC_FRAME.source.rotationDocumentation).toContain('iausofa.org');
    expect(GALACTIC_FRAME.source.centreDistance).toContain('1904.05721');
    expect(parseGalacticFrame(manifest)).toEqual(GALACTIC_FRAME);
    expect(() => parseGalacticFrame({ ...manifest, schema: 'wrong' })).toThrow('schema');
    expect(() => parseGalacticFrame({ ...manifest, definition: { ...manifest.definition, northGalacticPoleIcrsRaDeg: 192.86 } })).toThrow('Expected centre anchor');
    expect(() => parseGalacticFrame({ ...manifest, centre: { ...manifest.centre, distancePc: 8000 } })).toThrow('GRAVITY');
  });
});
