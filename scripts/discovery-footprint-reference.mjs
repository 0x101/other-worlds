// Independent discovery-geography audit. No application projection or grouping
// module is imported; exact archive strings and the Hammer definition are used directly.
export const DISCOVERY_FACILITY_VALUES = Object.freeze({
  kepler: 'Kepler',
  k2: 'K2',
  tess: 'Transiting Exoplanet Survey Satellite (TESS)',
});

export function independentDiscoveryFacilityCounts(rows) {
  const counts = { kepler: 0, k2: 0, tess: 0, other: 0 };
  for (const row of rows) {
    const key = Object.entries(DISCOVERY_FACILITY_VALUES).find(([, exactValue]) => exactValue === row.disc_facility)?.[0] ?? 'other';
    counts[key] += 1;
  }
  return counts;
}

export function independentDiscoveryPoint(row) {
  if (typeof row.pl_name !== 'string' || !row.pl_name || typeof row.disc_facility !== 'string' || !row.disc_facility) throw new Error('Discovery reference needs exact planet and facility strings.');
  if (!Number.isFinite(row.ra) || row.ra < 0 || row.ra >= 360 || !Number.isFinite(row.dec) || row.dec < -90 || row.dec > 90) throw new Error(`Invalid archive coordinates for ${row.pl_name}.`);
  const lambda = ((row.ra + 180) % 360 - 180) * Math.PI / 180;
  const phi = row.dec * Math.PI / 180;
  const denominator = Math.sqrt(1 + Math.cos(phi) * Math.cos(lambda / 2));
  return {
    planetName: row.pl_name,
    facility: row.disc_facility,
    ra: row.ra,
    dec: row.dec,
    x: 600 - 600 * Math.cos(phi) * Math.sin(lambda / 2) / denominator,
    y: 300 - 300 * Math.sin(phi) / denominator,
  };
}
