import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { Body, GeoMoon, HelioVector, KM_PER_AU, Rotation_EQJ_ECL, RotateVector } from 'astronomy-engine';
import { json2satrec, propagate } from 'satellite.js';
import { buildSnapshot } from './fetch-gaia-neighbourhood.mjs';
import { BARNARD_SOURCE_ID, independentGaiaObserverView, independentGaiaState, independentGaiaSunView } from './gaia-motion-reference.mjs';
import { independentGaiaSurveyPoint } from './gaia-survey-reference.mjs';
import { independentDiscoveryFacilityCounts, independentDiscoveryPoint } from './discovery-footprint-reference.mjs';

const root = process.cwd();
const read = async (relative) => readFile(path.join(root, relative), 'utf8');
const json = async (relative) => JSON.parse(await read(relative));
const sha256 = (content) => createHash('sha256').update(content).digest('hex');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const fields = ['pl_rade', 'pl_bmasse', 'pl_dens', 'pl_orbper', 'pl_orbsmax', 'pl_orbeccen', 'pl_eqt', 'pl_insol', 'st_teff', 'st_rad', 'st_mass', 'st_lum', 'sy_dist'];
const referenceWorlds = ['TRAPPIST-1 e', 'HD 189733 b', 'K2-18 b', 'Kepler-16 b', 'KIC 10001893 b'];

const baseText = await read('public/data/pscomppars.json');
const base = JSON.parse(baseText);
const baseProvenance = await json('public/data/provenance.json');
const traceText = await read('data/raw/pscomppars-traceability.json');
const traceRaw = JSON.parse(traceText);
const normalizedText = await read('public/data/pscomppars-traceability.json');
const normalized = JSON.parse(normalizedText);
const traceProvenance = await json('public/data/traceability-provenance.json');
const gaiaText = await read('data/raw/gaia-dr3-neighbourhood.csv');
const gaia = await json('src/data/gaia-neighbourhood.json');
const expectedGaia = buildSnapshot(gaiaText, gaia.retrievedAt);
assert(JSON.stringify(gaia) === JSON.stringify(expectedGaia), 'Gaia runtime snapshot does not exactly match its raw CSV, query, and transformations.');
assert(gaia.rawSha256 === sha256(gaiaText), 'Gaia raw snapshot hash mismatch.');
assert(await read('gaia-dr3-neighbourhood-query.sql') === `${gaia.query};\n`, 'Gaia query file differs from the manifest.');
assert(gaia.motionModel.status === 'DERIVED' && gaia.motionModel.timeScale === 'TCB' && gaia.motionModel.offsetUnit === 'Julian year', 'Gaia selected-time semantics changed.');
assert(gaia.motionModel.minYearOffset === -10000 && gaia.motionModel.maxYearOffset === 10000 && gaia.motionModel.stepYears === 1000, 'Gaia selected-time bounds or step changed.');
assert(gaia.motionModel.method.includes('mu_alpha_star') && gaia.motionModel.radialVelocityPolicy.includes('never an observed'), 'Gaia tangent-motion or radial-velocity assumption is not explicit.');
assert(gaia.motionModel.uncertaintyPolicy.includes('No selected-time covariance') && gaia.motionModel.distancePolicy.includes('display radius stays fixed'), 'Gaia uncertainty or fixed-radius policy changed.');
assert(gaia.source.astrometryDocumentation === 'https://gea.esac.esa.int/archive/documentation/GDR3/Gaia_archive/chap_datamodel/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html', 'Gaia astrometry field documentation changed.');
assert(gaia.transformations.some((entry) => entry.includes('receives no additional cos(dec)')) && gaia.transformations.some((entry) => entry.includes('NASA host overlay remains')), 'Gaia transformation disclosures are incomplete.');
assert(gaia.stars.every((star) => star.pmra_error > 0 && star.pmdec_error > 0), 'Gaia proper-motion uncertainties must remain finite and positive.');
const barnard = gaia.stars.find((star) => star.source_id === BARNARD_SOURCE_ID);
assert(barnard, 'Barnard’s Star is missing from the exact Gaia slice.');
const barnardReference = independentGaiaState(barnard, 0);
const barnardProbe = independentGaiaState(barnard, 1000);
const referenceUnit = barnardReference.positionPc.map((component) => component / barnardReference.distancePc);
const probeUnit = barnardProbe.positionPc.map((component) => component / barnardProbe.distancePc);
const barnardAngularChange = Math.acos(Math.max(-1, Math.min(1, referenceUnit.reduce((sum, component, index) => sum + component * probeUnit[index], 0))));
const barnardExpectedAngle = Math.atan(Math.hypot(barnard.pmra, barnard.pmdec) * Math.PI / (180 * 3600 * 1000) * 1000);
assert(Math.abs(barnardAngularChange - barnardExpectedAngle) < 1e-12, 'Independent Barnard +1,000-year tangent-motion probe disagrees with its angular contract.');
assert(barnardReference.displayRadius === barnardProbe.displayRadius && Math.abs(Math.hypot(...barnardProbe.displayPosition) - barnardReference.displayRadius) < 1e-12, 'Barnard display radius did not remain fixed at the J2016.0 median.');
assert(barnardProbe.ra !== barnardReference.ra && barnardProbe.dec !== barnardReference.dec && barnardProbe.distancePc > barnardReference.distancePc, 'Barnard selected-time probe did not independently change both direction and model distance.');
assert(gaia.observerModel.status === 'DERIVED' && gaia.observerModel.barnardSourceId === BARNARD_SOURCE_ID, 'Gaia observer identity or derivation status changed.');
assert(gaia.observerModel.geometryPolicy.includes('subtract Barnard’s selected-time derived Cartesian vector') && gaia.observerModel.displayPolicy.includes('no selected-time or observer-relative distance interval'), 'Gaia observer geometry or uncertainty policy is incomplete.');
assert(gaia.observerModel.overlayPolicy.includes('hidden for the Barnard observer') && gaia.observerModel.lightTimePolicy.includes('No light-time'), 'Gaia observer overlay or geometric-view policy is incomplete.');
const patternIds = gaia.observerModel.referencePattern.sourceIds;
assert(gaia.observerModel.referencePattern.status === 'IMAGINED' && gaia.observerModel.referencePattern.officialConstellation === false && patternIds.length === 6 && new Set(patternIds).size === 6 && !patternIds.includes(BARNARD_SOURCE_ID), 'Gaia reference thread must remain six distinct, unofficial, non-observer sources.');
const patternStar = gaia.stars.find((star) => star.source_id === patternIds[0]);
assert(patternStar, 'Gaia reference-thread probe source is missing.');
const patternSunProbe = independentGaiaObserverView(patternStar, barnard, 1000, 'sun');
const patternObserverProbe = independentGaiaObserverView(patternStar, barnard, 1000, 'barnard');
const expectedRelative = patternSunProbe.positionPc.map((component, index) => component - barnardProbe.positionPc[index]);
assert(patternObserverProbe.relativePositionPc.every((component, index) => Math.abs(component - expectedRelative[index]) < 1e-12), 'Independent observer-relative vector subtraction failed.');
assert(Math.abs(patternObserverProbe.observerDistancePc - Math.hypot(...expectedRelative)) < 1e-12 && Math.abs(patternObserverProbe.displayRadius - (5 + 13 * Math.log10(patternObserverProbe.observerDistancePc + 1))) < 1e-12, 'Observer-relative model distance or display transform failed.');
assert(patternObserverProbe.ra !== patternSunProbe.ra && patternObserverProbe.dec !== patternSunProbe.dec && Math.abs(Math.hypot(...patternObserverProbe.displayPosition) - patternObserverProbe.displayRadius) < 1e-12, 'Observer shift did not independently deform the reference source geometry.');
const homeProbe = independentGaiaSunView(barnard, 1000);
assert(homeProbe.relativePositionPc.every((component, index) => Math.abs(component + barnardProbe.positionPc[index]) < 1e-12) && Math.abs(homeProbe.observerDistancePc - barnardProbe.distancePc) < 1e-12, 'Home is not independently opposite the selected-time observer vector.');
let observerSelfExcluded = false;
try { independentGaiaObserverView(barnard, barnard, 1000, 'barnard'); } catch { observerSelfExcluded = true; }
assert(observerSelfExcluded, 'The observer must not acquire a sky direction from itself.');
const gaiaSurvey = await json('src/data/gaia-survey-context.json');
const gaiaSurveyImage = await readFile(path.join(root, 'public', gaiaSurvey.image.src.slice(1)));
assert(gaiaSurvey.status === 'DERIVED' && gaiaSurvey.image.projection === 'Hammer' && gaiaSurvey.image.coordinateFrame === 'Galactic', 'Gaia survey derivation or map projection changed.');
assert(gaiaSurvey.image.credit === 'ESA/Gaia/DPAC' && gaiaSurvey.image.license === 'CC BY-SA 3.0 IGO', 'Gaia survey attribution or license changed.');
assert(gaiaSurvey.image.width === 1500 && gaiaSurvey.image.height === 750 && gaiaSurvey.image.bytes === gaiaSurveyImage.byteLength && gaiaSurvey.image.sha256 === sha256(gaiaSurveyImage), 'Gaia survey image bytes, dimensions, or hash do not match the preserved asset.');
assert(gaiaSurvey.selection.sourceSnapshot === gaia.schema && gaiaSurvey.selection.rowCount === gaia.rowCount && gaiaSurvey.selection.referenceEpoch === 'J2016.0' && gaiaSurvey.selection.timeScale === 'TCB' && gaiaSurvey.selection.skyRegionFilter === 'NONE', 'Gaia survey selection contract is detached from the retained snapshot.');
const gaiaWhere = gaia.query.split(/\bWHERE\b/)[1]?.split(/\bORDER BY\b/)[0] ?? '';
assert(gaiaWhere && !/\bg\.(?:ra|dec)\s*(?:[<>=]|BETWEEN)/i.test(gaiaWhere), 'The preserved Gaia selection unexpectedly gained a sky-region predicate.');
const independentSurveyPoints = gaia.stars.map(independentGaiaSurveyPoint);
assert(independentSurveyPoints.length === 384 && new Set(independentSurveyPoints.map((point) => point.sourceId)).size === 384 && independentSurveyPoints.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1500 && point.y >= 0 && point.y <= 750), 'Independent Gaia survey projection did not conserve every exact source inside the image.');

const milkyWay = await json('src/data/milky-way-context.json');
const milkyWayImage = await readFile(path.join(root, 'public', milkyWay.image.src.slice(1)));
assert(milkyWay.schema === 'other-worlds/milky-way-context-v1' && milkyWay.status === 'IMAGINED' && milkyWay.created === '2025-01', 'Milky Way artwork identity or imagined status changed.');
assert(milkyWay.retrievedAt === '2026-12-06T07:30:24Z', 'Milky Way artwork retrieval instant changed.');
assert(milkyWay.image.credit === 'ESA/Gaia/DPAC, Stefan Payne-Wardenaar' && milkyWay.image.license === 'CC BY-SA 3.0 IGO', 'Milky Way attribution or license changed.');
assert(milkyWay.image.width === 1000 && milkyWay.image.height === 1000 && milkyWay.image.bytes === milkyWayImage.byteLength && milkyWay.image.sha256 === sha256(milkyWayImage), 'Milky Way artwork bytes, dimensions, or hash do not match the preserved asset.');
assert(milkyWay.image.orientation === 'FACE_ON' && milkyWay.image.labels === 'SOURCE_RETAINED' && milkyWay.image.modification === 'NONE', 'Milky Way source labels or unmodified-image contract changed.');
assert(milkyWay.subject.solarSystemLocation === 'SOURCE_ANNOTATED' && milkyWay.subject.gaiaInformedModel === true, 'Milky Way Solar System annotation or Gaia-model provenance changed.');
assert(milkyWay.subject.observedExteriorPhotograph === false && milkyWay.subject.currentCameraFootprint === false && milkyWay.subject.selectedTimeRendering === false && milkyWay.subject.completeStructureSolution === false && milkyWay.subject.proceduralStarfield === false, 'Milky Way scientific limitations changed.');
assert(milkyWay.integration.mount === 'GAIA_METHOD_ONLY' && milkyWay.integration.lazy === true && milkyWay.integration.newView === false && milkyWay.integration.newRenderer === false && milkyWay.integration.runtimeRemoteAsset === false, 'Milky Way integration boundary changed.');

const solar = await json('src/data/solar-system.json');
const solarBodies = [
  [Body.Mercury, 'Mercury'], [Body.Venus, 'Venus'], [Body.Earth, 'Earth'], [Body.Mars, 'Mars'],
  [Body.Jupiter, 'Jupiter'], [Body.Saturn, 'Saturn'], [Body.Uranus, 'Uranus'], [Body.Neptune, 'Neptune'],
];
const solarVector = (value) => [value.x, value.y, value.z].map((component) => Number(component.toFixed(12)));
const solarRotation = Rotation_EQJ_ECL();
assert(solar.epoch === '2026-11-26T00:00:00.000Z' && solar.source.version === '2.1.19', 'Solar reference epoch or generator version changed.');
assert(solar.units === 'au' && solar.frame.includes('EQJ') && solar.transformation.includes('Rotation_EQJ_ECL'), 'Solar source/display frame contract changed.');
assert(solar.bodies.length === solarBodies.length, 'Solar System must retain exactly eight planet centres.');
let comparedSolarBodies = 0;
for (const [body, name] of solarBodies) {
  const expectedEqj = HelioVector(body, new Date(solar.epoch));
  const expectedEcl = RotateVector(solarRotation, expectedEqj);
  const actual = solar.bodies[comparedSolarBodies];
  assert(actual.name === name, `Solar body order mismatch at ${name}.`);
  assert(actual.heliocentricAu === Number(expectedEqj.Length().toFixed(12)), `Solar heliocentric distance mismatch for ${name}.`);
  assert(JSON.stringify(actual.eqjAu) === JSON.stringify(solarVector(expectedEqj)), `Solar EQJ vector mismatch for ${name}.`);
  assert(JSON.stringify(actual.eclipticAu) === JSON.stringify(solarVector(expectedEcl)), `Solar ECL vector mismatch for ${name}.`);
  comparedSolarBodies += 1;
}
const selectedEpochProbe = HelioVector(Body.Mercury, new Date('2027-01-02T00:00:00.000Z'));
assert([selectedEpochProbe.x, selectedEpochProbe.y, selectedEpochProbe.z].every(Number.isFinite), 'Selected-epoch ephemeris probe is not finite.');
assert(JSON.stringify(solarVector(selectedEpochProbe)) !== JSON.stringify(solar.bodies[0].eqjAu), 'Selected-epoch probe did not change Mercury geometry.');

const issText = await read('data/raw/iss-omm.json');
const issRaw = JSON.parse(issText);
const iss = await json('src/data/iss-expedition.json');
assert(Array.isArray(issRaw) && issRaw.length === 1 && JSON.stringify(iss.elements) === JSON.stringify(issRaw[0]), 'ISS manifest does not exactly retain its single raw OMM record.');
assert(iss.object.noradCatalogueId === '25544' && iss.object.internationalDesignator === '1998-067A', 'ISS identity changed.');
assert(iss.source.rawSha256 === sha256(issText) && iss.source.sourceEpoch === `${issRaw[0].EPOCH}Z`, 'ISS raw hash or exact source epoch changed.');
assert(iss.source.referenceFrame === 'TEME' && iss.source.timeSystem === 'UTC' && iss.source.meanElementTheory === 'SGP4', 'ISS source semantics changed.');
assert(iss.position.units === 'km' && iss.position.frame === 'TEME' && iss.position.lightTimeCorrection === false && iss.position.uncertainty === null, 'ISS output contract changed.');
assert(iss.snapshotStatus === 'HISTORICAL' && iss.staleness.historical === true && iss.staleness.liveRefresh === false, 'ISS staleness/live-refresh contract changed.');
assert(iss.propagator.version === '7.2.0', 'ISS propagator version changed.');
const issSourceMs = Date.parse(iss.source.sourceEpoch);
const issWindowMs = 12 * 60 * 60 * 1000;
assert(iss.selection.defaultEpoch === new Date(issSourceMs).toISOString(), 'ISS default is not the millisecond-quantized source epoch.');
assert(iss.selection.minEpoch === new Date(issSourceMs - issWindowMs).toISOString() && iss.selection.maxEpoch === new Date(issSourceMs + issWindowMs).toISOString(), 'ISS selection bounds changed.');
const issSatrec = json2satrec(iss.elements);
const issReference = propagate(issSatrec, new Date(iss.selection.defaultEpoch));
assert(issReference && [issReference.position.x, issReference.position.y, issReference.position.z].every(Number.isFinite), 'ISS reference propagation failed.');
const issReferenceVector = solarVector(issReference.position);
assert(JSON.stringify(iss.referencePropagation.temeKm) === JSON.stringify(issReferenceVector), 'ISS reference TEME vector mismatch.');
assert(iss.referencePropagation.geocentricDistanceKm === Number(Math.hypot(...issReferenceVector).toFixed(12)), 'ISS reference geocentric distance mismatch.');
const issSelectedProbeEpoch = new Date(issSourceMs + 10 * 60 * 1000).toISOString();
const issSelectedProbe = propagate(issSatrec, new Date(issSelectedProbeEpoch));
assert(issSelectedProbe && [issSelectedProbe.position.x, issSelectedProbe.position.y, issSelectedProbe.position.z].every(Number.isFinite), 'ISS selected-time probe failed.');
assert(JSON.stringify(solarVector(issSelectedProbe.position)) !== JSON.stringify(issReferenceVector), 'ISS selected-time probe did not change TEME geometry.');

const moon = await json('src/data/moon-expedition.json');
assert(moon.schema === 'other-worlds/moon-expedition-v1' && moon.status === 'DERIVED' && moon.object.name === 'Moon', 'Moon identity or derivation status changed.');
assert(moon.source.name === 'Astronomy Engine' && moon.source.version === '2.1.19' && moon.source.method.includes('GeoMoon'), 'Moon generator or method changed.');
assert(moon.position.units === 'au' && moon.position.frame === 'EQJ/J2000' && moon.position.origin === 'Earth centre', 'Moon source units, frame, or origin changed.');
assert(moon.position.lightTimeCorrection === false && moon.position.aberrationCorrection === false && moon.position.uncertainty === null, 'Moon correction/uncertainty contract changed.');
assert(moon.source.timeSemantics.includes('UT1 and UTC') && moon.source.timeSemantics.includes('TT internally'), 'Moon time-scale limitations changed.');
const moonReferenceMs = Date.parse(moon.selection.defaultEpoch);
const moonWindowMs = 24 * 60 * 60 * 1000;
assert(moon.selection.defaultEpoch === '2026-12-18T00:00:00.000Z' && moon.referenceDerivation.epoch === moon.selection.defaultEpoch, 'Moon reference epoch changed.');
assert(moon.selection.minEpoch === new Date(moonReferenceMs - moonWindowMs).toISOString() && moon.selection.maxEpoch === new Date(moonReferenceMs + moonWindowMs).toISOString(), 'Moon selection bounds changed.');
assert(moon.selection.stepMinutes === 180 && moon.trace.halfSpanMinutes === 720 && moon.trace.sampleStepMinutes === 60, 'Moon explicit-step or trace contract changed.');
assert(moon.display.mapping.includes('(x,z,-y)') && moon.display.radialScale.includes('3.45') && moon.display.bodyMarker.includes('not an observed surface portrait'), 'Moon display or schematic-marker disclosure changed.');
const moonReference = GeoMoon(new Date(moon.selection.defaultEpoch));
const moonReferenceEcl = RotateVector(solarRotation, moonReference);
assert(JSON.stringify(moon.referenceDerivation.eqjAu) === JSON.stringify(solarVector(moonReference)), 'Moon reference EQJ vector mismatch.');
assert(JSON.stringify(moon.referenceDerivation.eclipticAu) === JSON.stringify(solarVector(moonReferenceEcl)), 'Moon reference ECL vector mismatch.');
assert(moon.referenceDerivation.geocentricDistanceKm === Number((moonReference.Length() * KM_PER_AU).toFixed(12)), 'Moon reference distance mismatch.');
const moonSelectedProbeEpoch = new Date(moonReferenceMs + 180 * 60 * 1000).toISOString();
const moonSelectedProbe = GeoMoon(new Date(moonSelectedProbeEpoch));
assert([moonSelectedProbe.x, moonSelectedProbe.y, moonSelectedProbe.z].every(Number.isFinite), 'Moon selected-time probe failed.');
assert(JSON.stringify(solarVector(moonSelectedProbe)) !== JSON.stringify(solarVector(moonReference)), 'Moon selected-time probe did not change EQJ geometry.');

assert(sha256(baseText) === '6bcd8b57617226da328e85bee5c2955755ee054ed4d775dd43f03855cb2cb362', 'The preserved base snapshot hash changed.');
assert(base.length === 6473 && base.length === baseProvenance.rowCount, 'Base row count does not match the verified snapshot.');
assert(new Set(base.map((row) => row.pl_name)).size === base.length, 'Base planet identifiers are not unique.');
assert(new Set(base.map((row) => row.hostname)).size === 4865, 'Base system count changed.');
assert(traceRaw.length === base.length && normalized.rows.length === base.length, 'Companion row counts differ.');
assert(normalized.schema === 'other-worlds/pscomppars-traceability-v1', 'Unexpected normalized schema.');
assert(normalized.fields.join(',') === traceProvenance.fields.join(','), 'Normalized fields differ from provenance.');

const discovery = await json('src/data/discovery-footprints.json');
assert(discovery.schema === 'other-worlds/discovery-footprints-v1' && discovery.status === 'DERIVED', 'Discovery-footprint schema or derivation status changed.');
assert(discovery.source.snapshotPath === 'public/data/pscomppars.json' && discovery.source.snapshotSha256 === sha256(baseText) && discovery.source.retrievedAt === baseProvenance.fetchedAt && discovery.source.rowCount === base.length, 'Discovery-footprint source is detached from the preserved base snapshot.');
assert(discovery.source.fields.planet === 'pl_name' && discovery.source.fields.host === 'hostname' && discovery.source.fields.rightAscension === 'ra' && discovery.source.fields.declination === 'dec' && discovery.source.fields.facility === 'disc_facility', 'Discovery-footprint field mapping changed.');
assert(discovery.source.coordinateUnits === 'decimal degrees' && discovery.source.coordinateSubject === 'PLANETARY_SYSTEM' && discovery.source.coordinateEpoch === 'UNSPECIFIED' && discovery.source.coordinateFrame === 'UNSPECIFIED' && discovery.source.coordinateUncertainty === 'NOT_RETAINED', 'Discovery-footprint coordinate subject, epoch/frame, or uncertainty was invented.');
assert(discovery.projection.type === 'Hammer' && discovery.projection.width === 1200 && discovery.projection.height === 600 && discovery.projection.centralRightAscensionDeg === 0 && discovery.projection.rightAscensionDirection === 'LEFT' && discovery.projection.north === 'UP', 'Discovery-footprint projection or orientation changed.');
assert(discovery.projection.transformation.includes('no propagation') && discovery.projection.transformation.includes('synthetic position'), 'Discovery-footprint transformation limits are incomplete.');
assert(discovery.policy.pointIdentity.includes('pl_name') && discovery.policy.pointIdentity.includes('Sibling planets can overlap') && discovery.policy.classification.includes('exact disc_facility') && discovery.policy.completeness.includes('No sensitivity'), 'Discovery-footprint identity/classification/completeness policy is incomplete.');
const independentDiscoveryPoints = base.map(independentDiscoveryPoint);
assert(independentDiscoveryPoints.length === 6473 && new Set(independentDiscoveryPoints.map((point) => point.planetName)).size === 6473, 'Independent discovery projection did not conserve every exact planet identity.');
assert(independentDiscoveryPoints.every((point, index) => point.ra === base[index].ra && point.dec === base[index].dec && point.facility === base[index].disc_facility && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1200 && point.y >= 0 && point.y <= 600), 'Independent discovery projection changed source fields or escaped the Hammer frame.');
const discoveryCounts = independentDiscoveryFacilityCounts(base);
assert(discoveryCounts.kepler === 2787 && discoveryCounts.k2 === 550 && discoveryCounts.tess === 1027 && discoveryCounts.other === 2109, 'Exact discovery-facility counts changed.');
for (const facility of discovery.facilities) assert(discoveryCounts[facility.id] === facility.rowCount && facility.exactDiscFacility === { kepler: 'Kepler', k2: 'K2', tess: 'Transiting Exoplanet Survey Satellite (TESS)' }[facility.id], `Discovery manifest mismatch for ${facility.id}.`);
const discoveryProbes = Object.fromEntries(['Kepler-16 b', 'K2-18 b', 'TOI-700 d', 'TRAPPIST-1 e'].map((name) => {
  const row = base.find((candidate) => candidate.pl_name === name);
  assert(row, `Discovery reference probe is missing: ${name}.`);
  return [name, independentDiscoveryPoint(row)];
}));
assert(discoveryProbes['Kepler-16 b'].facility === 'Kepler' && discoveryProbes['K2-18 b'].facility === 'K2' && discoveryProbes['TOI-700 d'].facility === 'Transiting Exoplanet Survey Satellite (TESS)' && discoveryProbes['TRAPPIST-1 e'].facility === 'Multiple Observatories', 'Named discovery probes no longer exercise the intended exact facilities.');

const baseByName = new Map(base.map((row) => [row.pl_name, row]));
const rawByName = new Map(traceRaw.map((row) => [row.pl_name, row]));
let comparedValues = 0;
let comparedNormalizedCells = 0;
for (let rowIndex = 0; rowIndex < traceRaw.length; rowIndex += 1) {
  const raw = traceRaw[rowIndex];
  const source = baseByName.get(raw.pl_name);
  assert(source && source.hostname === raw.hostname, `Identity mismatch for ${raw.pl_name}.`);
  for (const field of fields) {
    assert(source[field] === raw[field], `Source value mismatch for ${raw.pl_name}: ${field}.`);
    comparedValues += 1;
  }
  const encoded = normalized.rows[rowIndex];
  assert(encoded.length === normalized.fields.length, `Normalized row width mismatch at ${rowIndex}.`);
  normalized.fields.forEach((field, columnIndex) => {
    const expected = raw[field] ?? null;
    const actual = (field.endsWith('_reflink') || field === 'disc_refname') && typeof encoded[columnIndex] === 'number'
      ? normalized.references[encoded[columnIndex]] : encoded[columnIndex];
    assert(actual === expected, `Normalized value mismatch for ${raw.pl_name}: ${field}.`);
    comparedNormalizedCells += 1;
  });
}
for (const name of referenceWorlds) assert(baseByName.has(name) && rawByName.has(name), `Reference world missing: ${name}.`);

const architectureContracts = {
  'TRAPPIST-1 e': { hostname: 'TRAPPIST-1', sy_snum: 1, cb_flag: 0, pl_rade: 0.92, pl_bmasse: 0.692, pl_orbper: 6.101013, pl_orbsmax: 0.02925, pl_insol: 0.646, st_mass: 0.0898, st_rad: 0.1192, st_teff: 2566 },
  'Kepler-16 b': { hostname: 'Kepler-16', sy_snum: 2, cb_flag: 1, pl_orbper: 228.776, pl_orbsmax: 0.7048, st_mass: 0.6897, st_rad: 0.6489, st_teff: 4450 },
};
let architectureFieldsCompared = 0;
for (const [name, contract] of Object.entries(architectureContracts)) {
  const source = baseByName.get(name);
  for (const [field, expected] of Object.entries(contract)) {
    assert(source[field] === expected, `Architecture source contract changed for ${name}: ${field}.`);
    architectureFieldsCompared += 1;
  }
}
const trappistSiblings = base.filter((row) => row.hostname === 'TRAPPIST-1');
assert(trappistSiblings.length === 7 && trappistSiblings.every((row) => row.sy_snum === 1 && row.cb_flag === 0), 'TRAPPIST-1 must retain seven explicit single-star rows.');

const comparisonSource = baseByName.get('TRAPPIST-1 e');
const earthComparison = {
  status: 'DERIVED',
  subject: 'TRAPPIST-1 e beside Earth',
  sourceFields: {
    pl_rade: comparisonSource.pl_rade,
    pl_bmasse: comparisonSource.pl_bmasse,
    pl_orbper: comparisonSource.pl_orbper,
    pl_insol: comparisonSource.pl_insol,
  },
  earthReferences: { radius: 1, mass: 1, standardGravityMps2: 9.80665, orbitalPeriodDays: 365.25, insolation: 1 },
  derived: {
    gravityEarthRatio: comparisonSource.pl_bmasse / comparisonSource.pl_rade ** 2,
    orbitsPerEarthYear: 365.25 / comparisonSource.pl_orbper,
  },
  roundedDisplay: {
    radius: `${comparisonSource.pl_rade.toFixed(2)} R⊕`,
    gravity: `${(comparisonSource.pl_bmasse / comparisonSource.pl_rade ** 2).toFixed(2)} g`,
    starlight: `${comparisonSource.pl_insol.toFixed(2)} × Earth`,
    orbitsPerEarthYear: (365.25 / comparisonSource.pl_orbper).toFixed(1),
  },
  unknowns: ['atmosphere', 'surface conditions', 'oceans', 'life'],
  habitabilityClaim: false,
  observedSurface: false,
};
assert(earthComparison.roundedDisplay.radius === '0.92 R⊕' && earthComparison.roundedDisplay.gravity === '0.82 g' && earthComparison.roundedDisplay.starlight === '0.65 × Earth' && earthComparison.roundedDisplay.orbitsPerEarthYear === '59.9', 'Earth-comparison arithmetic or rounding changed.');

const report = {
  validatedAt: new Date().toISOString(),
  passed: true,
  base: { rows: base.length, planets: baseByName.size, systems: new Set(base.map((row) => row.hostname)).size, sha256: sha256(baseText), preserved: true },
  traceability: { rawRows: traceRaw.length, normalizedRows: normalized.rows.length, references: normalized.references.length, rawSha256: sha256(traceText), normalizedSha256: sha256(normalizedText), comparedValues, comparedNormalizedCells },
  systemArchitecture: {
    documentation: 'https://exoplanetarchive.ipac.caltech.edu/docs/API_PS_columns.html',
    semantics: 'sy_snum counts bound stars; cb_flag reports a planet orbiting a binary; st_mass is one stellar mass, never total binary mass.',
    oneMassKeplerFallback: 'explicit single-star rows only',
    trappistSingleStarRows: trappistSiblings.length,
    architectureFieldsCompared,
    contracts: architectureContracts,
  },
  earthComparison,
  discoveryFootprints: {
    status: discovery.status,
    rows: independentDiscoveryPoints.length,
    uniquePlanetNames: new Set(independentDiscoveryPoints.map((point) => point.planetName)).size,
    sourceSha256: discovery.source.snapshotSha256,
    retrievedAt: discovery.source.retrievedAt,
    coordinateUnits: discovery.source.coordinateUnits,
    coordinateSubject: discovery.source.coordinateSubject,
    coordinateEpoch: discovery.source.coordinateEpoch,
    coordinateFrame: discovery.source.coordinateFrame,
    coordinateUncertainty: discovery.source.coordinateUncertainty,
    projection: discovery.projection.type,
    orientation: `${discovery.projection.rightAscensionDirection} / north ${discovery.projection.north}`,
    facilityCounts: discoveryCounts,
    exactFacilityStrings: true,
    independentProjectionBoundsChecked: true,
    liveRefresh: false,
    completenessMap: false,
    sensitivityMap: false,
    probes: discoveryProbes,
  },
  solar: {
    referenceEpoch: solar.epoch,
    selectedEpochWindowUtc: ['2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z'],
    bodies: comparedSolarBodies,
    generator: `Astronomy Engine ${solar.source.version}`,
    units: solar.units,
    sourceFrame: 'EQJ/J2000',
    displayFrame: 'ECL/J2000',
    exactGeneratorMatch: true,
    selectedEpochProbe: '2027-01-02T00:00:00.000Z',
    lightTimeCorrection: false,
    aberrationCorrection: false,
  },
  iss: {
    object: 'ISS (ZARYA)',
    noradCatalogueId: '25544',
    rawSha256: iss.source.rawSha256,
    sourceEpoch: iss.source.sourceEpoch,
    retrievedAt: iss.source.retrievedAt,
    selectedEpochWindowUtc: [iss.selection.minEpoch, iss.selection.maxEpoch],
    propagator: `satellite.js ${iss.propagator.version}`,
    units: iss.position.units,
    frame: iss.position.frame,
    exactRawOmmMatch: true,
    exactReferenceMatch: true,
    selectedEpochProbe: issSelectedProbeEpoch,
    historical: true,
    liveRefresh: false,
    lightTimeCorrection: false,
    uncertainty: null,
  },
  moon: {
    object: 'Moon',
    referenceEpoch: moon.selection.defaultEpoch,
    generatedAt: moon.source.generatedAt,
    selectedEpochWindowUtc: [moon.selection.minEpoch, moon.selection.maxEpoch],
    generator: `Astronomy Engine ${moon.source.version}`,
    units: moon.position.units,
    sourceFrame: moon.position.frame,
    displayFrame: 'ECL/J2000',
    exactReferenceMatch: true,
    selectedEpochProbe: moonSelectedProbeEpoch,
    geocentricDistanceKm: moon.referenceDerivation.geocentricDistanceKm,
    lightTimeCorrection: false,
    aberrationCorrection: false,
    uncertainty: null,
    surfaceClaim: false,
    phaseClaim: false,
  },
  gaia: {
    rows: gaia.rowCount,
    uniqueSourceIds: new Set(gaia.stars.map((star) => star.source_id)).size,
    rawSha256: gaia.rawSha256,
    referenceEpoch: gaia.referenceEpoch,
    minimumParallaxMas: Math.min(...gaia.stars.map((star) => star.parallax)),
    minimumParallaxOverError: Math.min(...gaia.stars.map((star) => star.parallax_over_error)),
    distanceRangePc: [Math.min(...gaia.stars.map((star) => star.r_med_geo)), Math.max(...gaia.stars.map((star) => star.r_med_geo))],
    selectedTime: {
      status: gaia.motionModel.status,
      yearOffsetWindow: [gaia.motionModel.minYearOffset, gaia.motionModel.maxYearOffset],
      stepYears: gaia.motionModel.stepYears,
      timeScale: gaia.motionModel.timeScale,
      probeSourceId: BARNARD_SOURCE_ID,
      probeYearOffset: 1000,
      referenceRaDecDeg: [barnardReference.ra, barnardReference.dec],
      probeRaDecDeg: [barnardProbe.ra, barnardProbe.dec],
      angularChangeDeg: barnardAngularChange * 180 / Math.PI,
      referenceDistancePc: barnardReference.distancePc,
      probeModelDistancePc: barnardProbe.distancePc,
      fixedDisplayRadius: barnardProbe.displayRadius,
      radialVelocityAssumption: 0,
      selectedTimeCovariance: null,
    },
    observerShift: {
      status: gaia.observerModel.status,
      observer: 'Barnard’s Star',
      observerSourceId: BARNARD_SOURCE_ID,
      probeSourceId: patternStar.source_id,
      probeYearOffset: 1000,
      visibleSourceCount: gaia.rowCount - 1,
      observerSelfExcluded,
      relativePositionPc: patternObserverProbe.relativePositionPc,
      observerRelativeRaDecDeg: [patternObserverProbe.ra, patternObserverProbe.dec],
      observerRelativeModelDistancePc: patternObserverProbe.observerDistancePc,
      observerRelativeDistanceInterval: null,
      displayRadius: patternObserverProbe.displayRadius,
      homeRelativePositionPc: homeProbe.relativePositionPc,
      homeObserverRelativeModelDistancePc: homeProbe.observerDistancePc,
      homeDisplayPosition: homeProbe.displayPosition,
      nasaOverlay: 'hidden while shifted; restored at unchanged Sun-centred archive geometry',
      lightTimeCorrection: false,
      aberrationCorrection: false,
      referenceThread: {
        status: gaia.observerModel.referencePattern.status,
        officialConstellation: false,
        sourceIds: patternIds,
      },
    },
    surveyContext: {
      status: gaiaSurvey.status,
      referenceEpoch: gaiaSurvey.selection.referenceEpoch,
      timeScale: gaiaSurvey.selection.timeScale,
      observer: gaiaSurvey.selection.observer,
      pointCount: independentSurveyPoints.length,
      uniqueSourceIds: new Set(independentSurveyPoints.map((point) => point.sourceId)).size,
      skyRegionFilter: gaiaSurvey.selection.skyRegionFilter,
      projection: gaiaSurvey.image.projection,
      coordinateFrame: gaiaSurvey.image.coordinateFrame,
      imageBytes: gaiaSurveyImage.byteLength,
      imageSha256: sha256(gaiaSurveyImage),
      license: gaiaSurvey.image.license,
      fixedReference: true,
    },
    milkyWayContext: {
      status: milkyWay.status,
      created: milkyWay.created,
      retrievedAt: milkyWay.retrievedAt,
      imageBytes: milkyWayImage.byteLength,
      imageSha256: sha256(milkyWayImage),
      credit: milkyWay.image.credit,
      license: milkyWay.image.license,
      solarSystemLocation: milkyWay.subject.solarSystemLocation,
      observedExteriorPhotograph: false,
      completeStructureSolution: false,
      localLazyAsset: true,
      disconnectedView: false,
    },
    exactRawRuntimeMatch: true,
  },
  referenceWorlds,
  missingValuePolicy: 'All compared nulls remained null. No zero substitution or interpolation was applied.',
};
await mkdir(path.join(root, 'evidence'), { recursive: true });
await writeFile(path.join(root, 'evidence/data-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
