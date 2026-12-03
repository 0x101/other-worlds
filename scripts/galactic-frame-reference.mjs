// Independent validation reference for the IAU Galactic frame overlay (D037).
// Built from the precise-angle convention documented by kapteyn.celestial
// (NGP ICRS α 192.85948121°, δ +27.12825118°; north-celestial-pole Galactic
// longitude 122.93191857°) — deliberately NOT the application's canonical
// rounded-angle module, so the measured convention delta (≈ 0.007 arcsec in
// the rotation matrix, ≈ 2.3e-6° in derived l/b) is checked, never absorbed.
// Standard right-handed equatorial convention: u(α, δ) = (cos δ cos α, cos δ sin α, sin δ).
const DEG_TO_RAD = Math.PI / 180;

const NGP_RA_DEG = 192.85948121;
const NGP_DEC_DEG = 27.12825118;
const NODE_GALACTIC_LONGITUDE_DEG = 122.93191857 - 90;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unitIcrs = (raDeg, decDeg) => {
  const ra = raDeg * DEG_TO_RAD;
  const dec = decDeg * DEG_TO_RAD;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
};

const northPole = unitIcrs(NGP_RA_DEG, NGP_DEC_DEG);
const node = unitIcrs(NGP_RA_DEG + 90, 0);
const ascending = cross(northPole, node);
const nodeLongitude = NODE_GALACTIC_LONGITUDE_DEG * DEG_TO_RAD;
const centre = node.map((value, index) => Math.cos(nodeLongitude) * value - Math.sin(nodeLongitude) * ascending[index]);
const yAxis = cross(northPole, centre);

export function independentIcrsToGalactic(raDeg, decDeg) {
  const direction = unitIcrs(raDeg, decDeg);
  return {
    l: ((Math.atan2(dot(direction, yAxis), dot(direction, centre)) / DEG_TO_RAD) + 360) % 360,
    b: Math.asin(Math.max(-1, Math.min(1, dot(direction, northPole)))) / DEG_TO_RAD,
  };
}

export function independentGalacticToIcrs(lDeg, bDeg) {
  const l = lDeg * DEG_TO_RAD;
  const b = bDeg * DEG_TO_RAD;
  const direction = [0, 1, 2].map((axis) => Math.cos(b) * Math.cos(l) * centre[axis] + Math.cos(b) * Math.sin(l) * yAxis[axis] + Math.sin(b) * northPole[axis]);
  return {
    ra: ((Math.atan2(direction[1], direction[0]) / DEG_TO_RAD) + 360) % 360,
    dec: Math.asin(Math.max(-1, Math.min(1, direction[2]))) / DEG_TO_RAD,
  };
}

// Application display convention rewritten locally: x = r cos δ cos α, y = r sin δ, z = r cos δ sin α.
const displayPosition = (raDeg, decDeg, radius) => {
  const ra = raDeg * DEG_TO_RAD;
  const dec = decDeg * DEG_TO_RAD;
  return [radius * Math.cos(dec) * Math.cos(ra), radius * Math.sin(dec), radius * Math.cos(dec) * Math.sin(ra)];
};

export function independentGalacticCentreDirection() {
  return independentGalacticToIcrs(0, 0);
}

export function independentGalacticCentreDisplay(radius) {
  const { ra, dec } = independentGalacticCentreDirection();
  return displayPosition(ra, dec, radius);
}

export function independentGalacticPlaneCircle(radius, segments = 128) {
  return Array.from({ length: segments }, (_, index) => {
    const { ra, dec } = independentGalacticToIcrs((index * 360) / segments, 0);
    return displayPosition(ra, dec, radius);
  });
}
