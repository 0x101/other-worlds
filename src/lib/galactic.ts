import manifest from '../data/galactic-frame.json';
import { GAIA_NEIGHBOURHOOD, directionDisplayPosition, gaiaDisplayRadius } from './gaia';

/**
 * IAU Galactic coordinate frame, Hipparcos-catalogue formulation as implemented
 * by IAU SOFA iauIcrs2g/iauG2icrs. The rotation matrix is recomputed from the
 * three canonical angles (regarded as exact), never copied at 10-decimal
 * precision. All rotation math here uses the standard right-handed equatorial
 * convention — u(α, δ) = (cos δ · cos α, cos δ · sin α, sin δ) — and converts to
 * the application's display axes only at the edge via directionDisplayPosition.
 */

export interface GalacticFrameContract {
  schema: string;
  title: string;
  status: 'DERIVED';
  retrievedAt: string;
  definition: {
    system: string;
    northGalacticPoleIcrsRaDeg: number;
    northGalacticPoleIcrsDecDeg: number;
    ascendingNodeGalacticLongitudeDeg: number;
    anglesRegardedAsExact: boolean;
    matrixPolicy: string;
    epochPolicy: string;
  };
  centre: {
    galacticLongitudeDeg: number;
    galacticLatitudeDeg: number;
    distancePc: number;
    distanceStatErrorPc: number;
    distanceSysErrorPc: number;
    distanceStatus: 'MEASURED';
    distancePolicy: string;
    markerPolicy: string;
  };
  planePolicy: string;
  guideRadiusPolicy: string;
  expectedCentreIcrs: { raDeg: number; decDeg: number; note: string };
  source: {
    rotationDocumentation: string;
    rotationImplementation: string;
    primaryReference: string;
    anglesQuotedFrom: string;
    crossCheck: string;
    centreDistance: string;
    attribution: string;
  };
}

const DEG_TO_RAD = Math.PI / 180;

type Vec3 = [number, number, number];

function unitIcrs(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * DEG_TO_RAD;
  const dec = decDeg * DEG_TO_RAD;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function buildRotation(ngpRaDeg: number, ngpDecDeg: number, nodeLongitudeDeg: number): [Vec3, Vec3, Vec3] {
  const nodeLongitude = nodeLongitudeDeg * DEG_TO_RAD;
  const northPole = unitIcrs(ngpRaDeg, ngpDecDeg);
  // Ascending node of the Galactic equator on the ICRS equator, at α = NGP α + 90°.
  const node: Vec3 = [-Math.sin(ngpRaDeg * DEG_TO_RAD), Math.cos(ngpRaDeg * DEG_TO_RAD), 0];
  const ascending = cross(northPole, node);
  // The centre direction lies on the Galactic equator at l = 0, i.e. at angle
  // −nodeLongitude from the ascending node along increasing l.
  const centre = node.map((value, index) => Math.cos(nodeLongitude) * value - Math.sin(nodeLongitude) * ascending[index]) as Vec3;
  return [centre, cross(northPole, centre), northPole];
}

export function parseGalacticFrame(input: unknown): GalacticFrameContract {
  requireCondition(input && typeof input === 'object', 'Galactic frame contract is not an object.');
  const raw = input as Record<string, unknown>;
  requireCondition(raw.schema === 'other-worlds/galactic-frame-v1', 'Unexpected Galactic frame schema.');
  requireCondition(raw.status === 'DERIVED', 'Galactic frame guides must remain explicitly derived.');
  for (const field of ['title', 'retrievedAt', 'planePolicy', 'guideRadiusPolicy']) requireCondition(typeof raw[field] === 'string' && raw[field], `Missing Galactic frame metadata: ${field}.`);
  requireCondition(!Number.isNaN(Date.parse(raw.retrievedAt as string)), 'Galactic frame retrieval time must be a parseable ISO instant.');
  const definition = raw.definition as Record<string, unknown> | undefined;
  requireCondition(definition && typeof definition === 'object', 'Missing Galactic frame definition.');
  const ngpRa = definition.northGalacticPoleIcrsRaDeg;
  const ngpDec = definition.northGalacticPoleIcrsDecDeg;
  const node = definition.ascendingNodeGalacticLongitudeDeg;
  requireCondition(typeof ngpRa === 'number' && ngpRa >= 0 && ngpRa < 360, 'Invalid north Galactic pole RA.');
  requireCondition(typeof ngpDec === 'number' && ngpDec >= -90 && ngpDec <= 90, 'Invalid north Galactic pole Dec.');
  requireCondition(typeof node === 'number' && node >= 0 && node < 360, 'Invalid ascending-node longitude.');
  requireCondition(definition.anglesRegardedAsExact === true, 'Canonical Galactic angles must remain regarded as exact.');
  for (const field of ['system', 'matrixPolicy', 'epochPolicy']) requireCondition(typeof definition[field] === 'string' && definition[field], `Missing Galactic frame definition policy: ${field}.`);
  const centre = raw.centre as Record<string, unknown> | undefined;
  requireCondition(centre && typeof centre === 'object', 'Missing Galactic centre context.');
  requireCondition(centre.galacticLongitudeDeg === 0 && centre.galacticLatitudeDeg === 0, 'The Galactic centre is definitionally (0, 0).');
  requireCondition(centre.distancePc === 8178 && centre.distanceStatErrorPc === 13 && centre.distanceSysErrorPc === 22 && centre.distanceStatus === 'MEASURED', 'Galactic centre distance must remain the pinned GRAVITY 2019 published context.');
  for (const field of ['distancePolicy', 'markerPolicy']) requireCondition(typeof centre[field] === 'string' && centre[field], `Missing Galactic centre policy: ${field}.`);
  const source = raw.source as Record<string, unknown> | undefined;
  requireCondition(source && typeof source === 'object', 'Missing Galactic frame sources.');
  for (const field of ['rotationDocumentation', 'rotationImplementation', 'primaryReference', 'anglesQuotedFrom', 'crossCheck', 'centreDistance', 'attribution']) requireCondition(typeof source[field] === 'string' && source[field], `Missing Galactic frame source: ${field}.`);
  const expected = raw.expectedCentreIcrs as Record<string, unknown> | undefined;
  requireCondition(expected && typeof expected.raDeg === 'number' && typeof expected.decDeg === 'number', 'Missing expected centre self-consistency anchor.');
  const [centreUnit] = buildRotation(ngpRa, ngpDec, node);
  const actualRa = ((Math.atan2(centreUnit[1], centreUnit[0]) / DEG_TO_RAD) + 360) % 360;
  const actualDec = Math.asin(centreUnit[2]) / DEG_TO_RAD;
  requireCondition(Math.abs(actualRa - (expected.raDeg as number)) < 1e-6 && Math.abs(actualDec - (expected.decDeg as number)) < 1e-6, 'Expected centre anchor disagrees with the recomputed rotation.');
  return raw as unknown as GalacticFrameContract;
}

export const GALACTIC_FRAME = parseGalacticFrame(manifest);

/** ICRS → Galactic rotation rows [x_g (centre), y_g, z_g (north pole)] in standard equatorial Cartesian. */
export const ICRS_TO_GALACTIC_MATRIX = buildRotation(
  GALACTIC_FRAME.definition.northGalacticPoleIcrsRaDeg,
  GALACTIC_FRAME.definition.northGalacticPoleIcrsDecDeg,
  GALACTIC_FRAME.definition.ascendingNodeGalacticLongitudeDeg,
);

const [GALACTIC_X, GALACTIC_Y, GALACTIC_Z] = ICRS_TO_GALACTIC_MATRIX;

function requireDirection(raDeg: number, decDeg: number): void {
  requireCondition(Number.isFinite(raDeg) && Number.isFinite(decDeg) && decDeg >= -90 && decDeg <= 90, 'A finite ICRS direction with −90° ≤ δ ≤ 90° is required.');
}

export function icrsToGalactic(raDeg: number, decDeg: number): { l: number; b: number } {
  requireDirection(raDeg, decDeg);
  const direction = unitIcrs(raDeg, decDeg);
  const l = ((Math.atan2(dot(direction, GALACTIC_Y), dot(direction, GALACTIC_X)) / DEG_TO_RAD) + 360) % 360;
  const b = Math.asin(Math.max(-1, Math.min(1, dot(direction, GALACTIC_Z)))) / DEG_TO_RAD;
  return { l, b };
}

export function galacticToIcrs(lDeg: number, bDeg: number): { ra: number; dec: number } {
  requireCondition(Number.isFinite(lDeg) && Number.isFinite(bDeg) && bDeg >= -90 && bDeg <= 90, 'A finite Galactic direction with −90° ≤ b ≤ 90° is required.');
  const l = lDeg * DEG_TO_RAD;
  const b = bDeg * DEG_TO_RAD;
  const direction = [0, 1, 2].map((axis) => Math.cos(b) * Math.cos(l) * GALACTIC_X[axis] + Math.cos(b) * Math.sin(l) * GALACTIC_Y[axis] + Math.sin(b) * GALACTIC_Z[axis]) as Vec3;
  return {
    ra: ((Math.atan2(direction[1], direction[0]) / DEG_TO_RAD) + 360) % 360,
    dec: Math.asin(Math.max(-1, Math.min(1, direction[2]))) / DEG_TO_RAD,
  };
}

/** Sun-defined Galactic-centre direction (l = 0, b = 0) expressed in ICRS. */
export const GALACTIC_CENTRE_ICRS = galacticToIcrs(0, 0);

/** Display radius enclosing the bounded retained catalogue; a display convenience, not a physical quantity. */
export const GALACTIC_GUIDE_RADIUS = Math.max(...GAIA_NEIGHBOURHOOD.stars.map((star) => gaiaDisplayRadius(star.r_med_geo))) + 2;

export const GALACTIC_PLANE_SEGMENTS = 128;

/** The b = 0 Galactic-equator direction circle in display coordinates; observer-invariant definitional geometry. */
export function galacticPlaneDisplayCircle(radius = GALACTIC_GUIDE_RADIUS, segments = GALACTIC_PLANE_SEGMENTS) {
  requireCondition(Number.isFinite(radius) && radius > 0, 'Galactic plane guide radius must be positive and finite.');
  requireCondition(Number.isSafeInteger(segments) && segments >= 32 && segments <= 720, 'Galactic plane guide needs 32–720 segments.');
  return Array.from({ length: segments }, (_, index) => {
    const { ra, dec } = galacticToIcrs((index * 360) / segments, 0);
    return directionDisplayPosition(ra * DEG_TO_RAD, dec * DEG_TO_RAD, radius);
  });
}

/** Display position of the Sun-defined centre direction at the guide radius. */
export const GALACTIC_CENTRE_DISPLAY = directionDisplayPosition(GALACTIC_CENTRE_ICRS.ra * DEG_TO_RAD, GALACTIC_CENTRE_ICRS.dec * DEG_TO_RAD, GALACTIC_GUIDE_RADIUS);

/** Exact-link state: the Galactic frame overlay only answers to the literal `galacticFrame=1`. */
export function normalizeGalacticFrame(value: string | null): boolean {
  return value === '1';
}
