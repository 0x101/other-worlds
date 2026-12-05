import { describe, expect, it } from 'vitest';
import snapshot from '../../public/data/pscomppars.json';
import manifest from '../data/discovery-footprints.json';
import { parseCatalogue } from './catalogue';
import { archiveHammerPoint, buildDiscoveryFootprints, DISCOVERY_FOOTPRINTS, discoveryFacilityFor, parseDiscoveryFootprints, selectDiscoveryFootprints, type DiscoverySelection } from './discoveryFootprints';

const catalogue = parseCatalogue(snapshot);
const allPoints = buildDiscoveryFootprints(catalogue.planets);

describe('discovery footprints', () => {
  it('pins the preserved source, explicit unknown coordinate semantics, projection, and exact facility contract', () => {
    expect(parseDiscoveryFootprints(manifest)).toEqual(DISCOVERY_FOOTPRINTS);
    expect(DISCOVERY_FOOTPRINTS.source).toMatchObject({ rowCount: 6473, snapshotSha256: '6bcd8b57617226da328e85bee5c2955755ee054ed4d775dd43f03855cb2cb362', retrievedAt: '2026-11-26T05:39:40.440Z', coordinateSubject: 'PLANETARY_SYSTEM', coordinateEpoch: 'UNSPECIFIED', coordinateFrame: 'UNSPECIFIED', coordinateUncertainty: 'NOT_RETAINED' });
    expect(DISCOVERY_FOOTPRINTS.projection).toMatchObject({ type: 'Hammer', width: 1200, height: 600, centralRightAscensionDeg: 0, rightAscensionDirection: 'LEFT', north: 'UP' });
    expect(DISCOVERY_FOOTPRINTS.facilities.map((facility) => [facility.exactDiscFacility, facility.rowCount])).toEqual([['Kepler', 2787], ['K2', 550], ['Transiting Exoplanet Survey Satellite (TESS)', 1027]]);
    expect(() => parseDiscoveryFootprints({ ...manifest, source: { ...manifest.source, coordinateSubject: 'HOST_STAR' } })).toThrow(/coordinate subject/);
    expect(() => parseDiscoveryFootprints({ ...manifest, source: { ...manifest.source, coordinateEpoch: 'J2000' } })).toThrow(/epoch\/frame/);
    expect(() => parseDiscoveryFootprints({ ...manifest, facilities: manifest.facilities.map((facility, index) => index === 2 ? { ...facility, exactDiscFacility: 'TESS' } : facility) })).toThrow(/exact TESS facility string/);
    expect(() => parseDiscoveryFootprints({ ...manifest, projection: { ...manifest.projection, type: 'Mercator' } })).toThrow(/Hammer/);
  });

  it('registers the Hammer centre, poles, orientation, and both sides of the RA 180° seam', () => {
    expect(archiveHammerPoint(0, 0)).toEqual({ x: 600, y: 300 });
    expect(archiveHammerPoint(0, 90)).toEqual({ x: 600, y: 0 });
    expect(archiveHammerPoint(0, -90)).toEqual({ x: 600, y: 600 });
    expect(archiveHammerPoint(180, 0).x).toBeCloseTo(1200, 10);
    expect(archiveHammerPoint(179.999, 0).x).toBeLessThan(0.01);
    expect(archiveHammerPoint(180.001, 0).x).toBeGreaterThan(1199.99);
    expect(archiveHammerPoint(90, 0).x).toBeLessThan(600);
    expect(archiveHammerPoint(270, 0).x).toBeGreaterThan(600);
    expect(archiveHammerPoint(90, 0).y).toBe(300);
    for (const [ra, dec] of [[-0.01, 0], [360, 0], [0, 91], [0, -91], [Number.NaN, 0], [0, Number.POSITIVE_INFINITY]]) expect(() => archiveHammerPoint(ra, dec)).toThrow();
  });

  it('conserves every exact planet identity and source coordinate once, without distance or synthetic fields', () => {
    expect(allPoints).toHaveLength(6473);
    expect(new Set(allPoints.map((point) => point.planetName))).toEqual(new Set(catalogue.planets.map((planet) => planet.pl_name)));
    allPoints.forEach((point, index) => {
      const source = catalogue.planets[index];
      expect(point).toEqual({ planetName: source.pl_name, hostName: source.hostname, facility: point.facility, discFacility: source.disc_facility, ra: source.ra, dec: source.dec, ...archiveHammerPoint(source.ra!, source.dec!) });
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(1200);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(600);
      expect(Object.keys(point).sort()).toEqual(['dec', 'discFacility', 'facility', 'hostName', 'planetName', 'ra', 'x', 'y']);
    });
  });

  it('isolates exact facility strings and restores all rows without confusing names or telescopes', () => {
    expect(discoveryFacilityFor('Kepler')).toBe('kepler');
    expect(discoveryFacilityFor('K2')).toBe('k2');
    expect(discoveryFacilityFor('Transiting Exoplanet Survey Satellite (TESS)')).toBe('tess');
    expect(discoveryFacilityFor('Multiple Observatories')).toBe('other');
    expect(() => discoveryFacilityFor('')).toThrow(/non-empty/);
    expect(selectDiscoveryFootprints(allPoints, 'all')).toBe(allPoints);
    for (const [selection, count, exact] of [['kepler', 2787, 'Kepler'], ['k2', 550, 'K2'], ['tess', 1027, 'Transiting Exoplanet Survey Satellite (TESS)']] as const) {
      const selected = selectDiscoveryFootprints(allPoints, selection);
      expect(selected).toHaveLength(count);
      expect(selected.every((point) => point.facility === selection && point.discFacility === exact)).toBe(true);
    }
    expect(allPoints.filter((point) => point.facility === 'other')).toHaveLength(2109);
    expect(() => selectDiscoveryFootprints(allPoints, 'kepler-16' as DiscoverySelection)).toThrow(/Unknown discovery-facility/);

    const namedLikeKepler = { ...catalogue.planets[0], pl_name: 'Kepler-name-is-not-a-facility b', disc_facility: 'Another Observatory' };
    const namedLikeK2 = { ...catalogue.planets[1], pl_name: 'K2-name-is-not-a-facility b', disc_facility: 'Kepler' };
    const contract = { ...DISCOVERY_FOOTPRINTS, source: { ...DISCOVERY_FOOTPRINTS.source, rowCount: 2 }, facilities: DISCOVERY_FOOTPRINTS.facilities.map((facility) => ({ ...facility, rowCount: facility.id === 'kepler' ? 1 : 0 })) };
    expect(buildDiscoveryFootprints([namedLikeKepler, namedLikeK2], contract).map((point) => point.facility)).toEqual(['other', 'kepler']);
  });

  it('fails closed on missing coordinates, duplicate identities, or detached manifest counts', () => {
    const singleRowContract = { ...DISCOVERY_FOOTPRINTS, source: { ...DISCOVERY_FOOTPRINTS.source, rowCount: 1 }, facilities: DISCOVERY_FOOTPRINTS.facilities.map((facility) => ({ ...facility, rowCount: facility.exactDiscFacility === catalogue.planets[0].disc_facility ? 1 : 0 })) };
    expect(() => buildDiscoveryFootprints([{ ...catalogue.planets[0], ra: null }], singleRowContract)).toThrow(/lacks archive RA\/Dec/);
    expect(() => buildDiscoveryFootprints([{ ...catalogue.planets[0], dec: 91 }], singleRowContract)).toThrow(/declination/);
    expect(() => buildDiscoveryFootprints([catalogue.planets[0], catalogue.planets[0]], { ...DISCOVERY_FOOTPRINTS, source: { ...DISCOVERY_FOOTPRINTS.source, rowCount: 2 }, facilities: DISCOVERY_FOOTPRINTS.facilities.map((facility) => ({ ...facility, rowCount: 0 })) })).toThrow(/Duplicate/);
    expect(() => buildDiscoveryFootprints(catalogue.planets, { ...DISCOVERY_FOOTPRINTS, facilities: DISCOVERY_FOOTPRINTS.facilities.map((facility) => facility.id === 'k2' ? { ...facility, rowCount: 549 } : facility) })).toThrow(/Exact K2 facility count mismatch/);
  });
});
