import manifest from '../data/discovery-footprints.json';
import type { PlanetRow } from '../types';

export type DiscoveryFacilityId = 'kepler' | 'k2' | 'tess';
export type DiscoveryFacilityKey = DiscoveryFacilityId | 'other';
export type DiscoverySelection = 'all' | DiscoveryFacilityId;

export interface DiscoveryFootprintsContract {
  schema: 'other-worlds/discovery-footprints-v1';
  title: 'Discovery has a geography';
  status: 'DERIVED';
  source: {
    snapshotPath: 'public/data/pscomppars.json';
    snapshotSha256: string;
    retrievedAt: string;
    table: 'pscomppars';
    rowCount: number;
    documentation: string;
    requestProvenance: 'public/data/provenance.json';
    fields: {
      planet: 'pl_name';
      host: 'hostname';
      rightAscension: 'ra';
      declination: 'dec';
      facility: 'disc_facility';
    };
    coordinateUnits: 'decimal degrees';
    coordinateSubject: 'PLANETARY_SYSTEM';
    coordinateEpoch: 'UNSPECIFIED';
    coordinateFrame: 'UNSPECIFIED';
    coordinateUncertainty: 'NOT_RETAINED';
    compositeCaveat: string;
  };
  projection: {
    type: 'Hammer';
    width: 1200;
    height: 600;
    centralRightAscensionDeg: 0;
    rightAscensionDirection: 'LEFT';
    north: 'UP';
    transformation: string;
  };
  facilities: Array<{
    id: DiscoveryFacilityId;
    label: 'Kepler' | 'K2' | 'TESS';
    exactDiscFacility: string;
    rowCount: number;
    context: string;
    sourceUrl: string;
  }>;
  policy: {
    pointIdentity: string;
    classification: string;
    completeness: string;
    scope: string;
    rendering: string;
  };
}

export interface DiscoveryFootprintPoint {
  planetName: string;
  hostName: string;
  facility: DiscoveryFacilityKey;
  discFacility: string;
  ra: number;
  dec: number;
  x: number;
  y: number;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function requireNonEmpty(value: unknown, message: string): asserts value is string {
  requireCondition(typeof value === 'string' && value.trim().length > 0, message);
}

export function parseDiscoveryFootprints(input: unknown): DiscoveryFootprintsContract {
  requireCondition(input && typeof input === 'object', 'Discovery-footprint contract is not an object.');
  const raw = input as Record<string, unknown>;
  requireCondition(raw.schema === 'other-worlds/discovery-footprints-v1' && raw.title === 'Discovery has a geography', 'Unexpected discovery-footprint schema or title.');
  requireCondition(raw.status === 'DERIVED', 'Discovery-footprint projection must remain explicitly derived.');
  const source = raw.source as Record<string, unknown> | undefined;
  requireCondition(source && typeof source === 'object', 'Missing discovery-footprint source contract.');
  requireCondition(source.snapshotPath === 'public/data/pscomppars.json' && source.requestProvenance === 'public/data/provenance.json' && source.table === 'pscomppars', 'Discovery-footprint snapshot identity changed.');
  requireCondition(typeof source.snapshotSha256 === 'string' && /^[a-f0-9]{64}$/.test(source.snapshotSha256), 'Discovery-footprint source needs a SHA-256 hash.');
  requireCondition(typeof source.retrievedAt === 'string' && !Number.isNaN(Date.parse(source.retrievedAt)), 'Discovery-footprint source needs a valid retrieval instant.');
  requireCondition(Number.isInteger(source.rowCount) && Number(source.rowCount) > 0, 'Discovery-footprint source row count must be a positive integer.');
  requireCondition(source.documentation === 'https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html', 'Discovery-footprint column documentation changed.');
  const fields = source.fields as Record<string, unknown> | undefined;
  requireCondition(fields && fields.planet === 'pl_name' && fields.host === 'hostname' && fields.rightAscension === 'ra' && fields.declination === 'dec' && fields.facility === 'disc_facility', 'Discovery-footprint source field mapping changed.');
  requireCondition(source.coordinateUnits === 'decimal degrees' && source.coordinateSubject === 'PLANETARY_SYSTEM' && source.coordinateEpoch === 'UNSPECIFIED' && source.coordinateFrame === 'UNSPECIFIED' && source.coordinateUncertainty === 'NOT_RETAINED', 'Discovery-footprint coordinate subject, units, epoch/frame, or uncertainty disclosure changed.');
  requireNonEmpty(source.compositeCaveat, 'Discovery-footprint composite-table caveat is missing.');
  const projection = raw.projection as Record<string, unknown> | undefined;
  requireCondition(projection && projection.type === 'Hammer' && projection.width === 1200 && projection.height === 600, 'Discovery-footprint projection must use the pinned 1200 × 600 Hammer frame.');
  requireCondition(projection.centralRightAscensionDeg === 0 && projection.rightAscensionDirection === 'LEFT' && projection.north === 'UP', 'Discovery-footprint orientation changed.');
  requireNonEmpty(projection.transformation, 'Discovery-footprint projection transformation is missing.');
  requireCondition(Array.isArray(raw.facilities) && raw.facilities.length === 3, 'Discovery-footprint contract requires exactly Kepler, K2, and TESS filters.');
  const expectedFacilities = [
    ['kepler', 'Kepler', 'Kepler'],
    ['k2', 'K2', 'K2'],
    ['tess', 'TESS', 'Transiting Exoplanet Survey Satellite (TESS)'],
  ];
  raw.facilities.forEach((candidate, index) => {
    requireCondition(candidate && typeof candidate === 'object', `Invalid discovery facility ${index}.`);
    const facility = candidate as Record<string, unknown>;
    const [id, label, exactDiscFacility] = expectedFacilities[index];
    requireCondition(facility.id === id && facility.label === label && facility.exactDiscFacility === exactDiscFacility, `Discovery facility ${index} must use the exact ${label} facility string.`);
    requireCondition(Number.isInteger(facility.rowCount) && Number(facility.rowCount) > 0, `Discovery facility ${label} needs a positive integer row count.`);
    requireNonEmpty(facility.context, `Discovery facility ${label} needs bounded context.`);
    requireCondition(typeof facility.sourceUrl === 'string' && facility.sourceUrl.startsWith('https://'), `Discovery facility ${label} needs an HTTPS source.`);
  });
  const policy = raw.policy as Record<string, unknown> | undefined;
  requireCondition(policy && typeof policy === 'object', 'Missing discovery-footprint policies.');
  for (const field of ['pointIdentity', 'classification', 'completeness', 'scope', 'rendering']) requireNonEmpty(policy[field], `Missing discovery-footprint policy: ${field}.`);
  return raw as unknown as DiscoveryFootprintsContract;
}

export const DISCOVERY_FOOTPRINTS = parseDiscoveryFootprints(manifest);

/** Direct Hammer projection of archive RA/Dec; deliberately no epoch or frame transform. */
export function archiveHammerPoint(raDeg: number, decDeg: number): { x: number; y: number } {
  requireCondition(Number.isFinite(raDeg) && raDeg >= 0 && raDeg < 360, 'Archive right ascension must be finite in [0, 360).');
  requireCondition(Number.isFinite(decDeg) && decDeg >= -90 && decDeg <= 90, 'Archive declination must be finite in [−90, 90].');
  const longitude = ((raDeg + 180) % 360 - 180) * Math.PI / 180;
  const latitude = decDeg * Math.PI / 180;
  const cosLatitude = Math.cos(latitude);
  const denominator = Math.sqrt(1 + cosLatitude * Math.cos(longitude / 2));
  return {
    // RA 0° is centred, RA increases left, and north is up.
    x: 600 - 600 * cosLatitude * Math.sin(longitude / 2) / denominator,
    y: 300 - 300 * Math.sin(latitude) / denominator,
  };
}

export function discoveryFacilityFor(value: string): DiscoveryFacilityKey {
  requireNonEmpty(value, 'Discovery facility must be a non-empty archive string.');
  return DISCOVERY_FOOTPRINTS.facilities.find((facility) => facility.exactDiscFacility === value)?.id ?? 'other';
}

export function buildDiscoveryFootprints(planets: PlanetRow[], contract: DiscoveryFootprintsContract = DISCOVERY_FOOTPRINTS): DiscoveryFootprintPoint[] {
  requireCondition(planets.length === contract.source.rowCount, `Discovery-footprint row count mismatch: ${planets.length} received, ${contract.source.rowCount} expected.`);
  const names = new Set<string>();
  const counts: Record<DiscoveryFacilityId, number> = { kepler: 0, k2: 0, tess: 0 };
  const points = planets.map((planet, index): DiscoveryFootprintPoint => {
    requireNonEmpty(planet.pl_name, `Discovery-footprint row ${index} has no exact planet name.`);
    requireNonEmpty(planet.hostname, `Discovery-footprint row ${index} has no host name.`);
    requireCondition(!names.has(planet.pl_name), `Duplicate discovery-footprint planet identity: ${planet.pl_name}.`);
    names.add(planet.pl_name);
    requireNonEmpty(planet.disc_facility, `Discovery-footprint row ${planet.pl_name} has no facility string.`);
    const facility = contract.facilities.find((candidate) => candidate.exactDiscFacility === planet.disc_facility)?.id ?? 'other';
    if (facility !== 'other') counts[facility] += 1;
    requireCondition(planet.ra !== null && planet.dec !== null, `Discovery-footprint row ${planet.pl_name} lacks archive RA/Dec.`);
    const { x, y } = archiveHammerPoint(planet.ra, planet.dec);
    return { planetName: planet.pl_name, hostName: planet.hostname, facility, discFacility: planet.disc_facility, ra: planet.ra, dec: planet.dec, x, y };
  });
  for (const facility of contract.facilities) requireCondition(counts[facility.id] === facility.rowCount, `Exact ${facility.label} facility count mismatch: ${counts[facility.id]} received, ${facility.rowCount} expected.`);
  return points;
}

export function selectDiscoveryFootprints(points: DiscoveryFootprintPoint[], selection: DiscoverySelection): DiscoveryFootprintPoint[] {
  requireCondition(selection === 'all' || DISCOVERY_FOOTPRINTS.facilities.some((facility) => facility.id === selection), `Unknown discovery-facility selection: ${String(selection)}.`);
  return selection === 'all' ? points : points.filter((point) => point.facility === selection);
}
