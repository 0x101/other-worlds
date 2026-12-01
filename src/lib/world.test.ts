import { describe, expect, it } from 'vitest';
import { classifyWorld, derivedGravity, displayOrbit, generateWorld, systemArchitecture } from './world';
import { makePlanet } from '../test/fixtures';

describe('deterministic procedural worlds', () => {
  it('generates identical recipes for the same planet identifier', () => {
    const first = generateWorld(makePlanet({ pl_name: 'TRAPPIST-1 e', pl_rade: 0.92, pl_eqt: 250 }));
    const second = generateWorld(makePlanet({ pl_name: 'TRAPPIST-1 e', pl_rade: 0.92, pl_eqt: 250 }));
    const different = generateWorld(makePlanet({ pl_name: 'TRAPPIST-1 f', pl_rade: 0.92, pl_eqt: 250 }));
    expect(first).toEqual(second);
    expect(first.seed).not.toBe(different.seed);
  });

  it.each([
    [{ pl_rade: 11, pl_bmasse: 300 }, 'gas-giant', 'bands'],
    [{ pl_rade: 4, pl_bmasse: 20 }, 'ice-giant', 'ice-bands'],
    [{ pl_rade: 2.4, pl_bmasse: 8 }, 'sub-neptune', 'clouds'],
    [{ pl_rade: 1.1, pl_bmasse: 1.4 }, 'rocky', 'terrain'],
    [{ pl_rade: null, pl_bmasse: null }, 'unknown', 'clouds'],
  ] as const)('maps %s to a safe atmospheric or rocky treatment', (values, kind, surface) => {
    const world = generateWorld(makePlanet(values));
    expect(classifyWorld(makePlanet(values))).toBe(kind);
    expect(world.surface).toBe(surface);
    if (kind !== 'rocky') expect(world.surface).not.toBe('terrain');
  });

  it('uses measured parameters without replacing missing values', () => {
    const small = generateWorld(makePlanet({ pl_rade: 0.7 }));
    const large = generateWorld(makePlanet({ pl_rade: 1.7 }));
    expect(large.displayRadius).toBeGreaterThan(small.displayRadius);
    expect(derivedGravity(makePlanet({ pl_rade: null, pl_bmasse: 2 }))).toBeNull();
    expect(derivedGravity(makePlanet({ pl_rade: 2, pl_bmasse: 4 }))).toBeCloseTo(9.80665);
  });

  it('labels Kepler-derived and layout-only orbital scales explicitly', () => {
    expect(displayOrbit(makePlanet({ pl_orbsmax: 0.5 }), 0).basis).toBe('MEASURED');
    expect(displayOrbit(makePlanet({ pl_orbsmax: null, pl_orbper: 365.25, st_mass: 1, sy_snum: 1, cb_flag: 0 }), 0)).toMatchObject({ basis: 'DERIVED', au: 1 });
    expect(displayOrbit(makePlanet({ pl_orbsmax: null, pl_orbper: null }), 0).basis).toBe('IMAGINED');
  });

  it('distinguishes the preserved single-star and circumbinary contracts', () => {
    expect(systemArchitecture(makePlanet({ hostname: 'TRAPPIST-1', sy_snum: 1, cb_flag: 0 }))).toEqual({
      kind: 'single-star', starCount: 1, circumbinary: false,
    });
    expect(systemArchitecture(makePlanet({ hostname: 'Kepler-16', sy_snum: 2, cb_flag: 1 }))).toEqual({
      kind: 'circumbinary', starCount: 2, circumbinary: true,
    });
    expect(displayOrbit(makePlanet({ pl_orbsmax: 0.7048, sy_snum: 2, cb_flag: 1 }), 0)).toMatchObject({ basis: 'MEASURED', au: 0.7048 });
  });

  it('never derives a missing circumbinary radius from one stellar mass', () => {
    const orbit = displayOrbit(makePlanet({ pl_orbsmax: null, pl_orbper: 228.776, st_mass: 0.6897, sy_snum: 2, cb_flag: 1 }), 0);
    expect(orbit).toEqual({ radius: 5, basis: 'IMAGINED', au: null });
  });

  it('fails closed for unsupported or contradictory architecture fields', () => {
    expect(systemArchitecture(makePlanet({ sy_snum: 3, cb_flag: 0 })).kind).toBe('multi-star');
    expect(systemArchitecture(makePlanet({ hostname: 'PH1', sy_snum: 4, cb_flag: 1 }))).toEqual({
      kind: 'multi-star', starCount: 4, circumbinary: true,
    });
    expect(systemArchitecture(makePlanet({ sy_snum: null, cb_flag: null })).kind).toBe('unknown');
    expect(systemArchitecture(makePlanet({ sy_snum: 1, cb_flag: 1 })).kind).toBe('unknown');
    expect(displayOrbit(makePlanet({ pl_orbsmax: null, pl_orbper: 365.25, st_mass: 1, sy_snum: 2, cb_flag: 0 }), 0).basis).toBe('IMAGINED');
  });
});
