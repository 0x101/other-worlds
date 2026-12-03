import manifest from '../data/gaia-survey-context.json';
import { GAIA_NEIGHBOURHOOD } from './gaia';
import { icrsToGalactic } from './galactic';

export interface GaiaSurveyContextContract {
  schema: 'other-worlds/gaia-survey-context-v1';
  title: string;
  status: 'DERIVED';
  retrievedAt: string;
  image: {
    src: string;
    sourceUrl: string;
    sourcePage: string;
    explanationPage: string;
    credit: 'ESA/Gaia/DPAC';
    license: 'CC BY-SA 3.0 IGO';
    licenseUrl: string;
    width: 1500;
    height: 750;
    bytes: 146616;
    sha256: string;
    projection: 'Hammer';
    coordinateFrame: 'Galactic';
    orientation: string;
    release: 'Gaia EDR3';
    dr3Applicability: string;
    contentPolicy: string;
  };
  selection: {
    sourceSnapshot: 'other-worlds/gaia-dr3-neighbourhood-v1';
    rowCount: 384;
    referenceEpoch: 'J2016.0';
    timeScale: 'TCB';
    observer: 'Sun';
    status: 'DERIVED';
    skyRegionFilter: 'NONE';
    pointPolicy: string;
    fixedContextPolicy: string;
    completenessPolicy: string;
  };
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function parseGaiaSurveyContext(input: unknown): GaiaSurveyContextContract {
  requireCondition(input && typeof input === 'object', 'Gaia survey context is not an object.');
  const raw = input as Record<string, unknown>;
  requireCondition(raw.schema === 'other-worlds/gaia-survey-context-v1', 'Unexpected Gaia survey-context schema.');
  requireCondition(raw.status === 'DERIVED', 'Gaia survey context must remain explicitly derived.');
  requireCondition(typeof raw.title === 'string' && raw.title && typeof raw.retrievedAt === 'string' && !Number.isNaN(Date.parse(raw.retrievedAt)), 'Gaia survey context needs a title and valid retrieval instant.');
  const image = raw.image as Record<string, unknown> | undefined;
  requireCondition(image && typeof image === 'object', 'Missing Gaia survey image contract.');
  requireCondition(image.src === '/images/gaia-edr3-source-density.jpg' && image.credit === 'ESA/Gaia/DPAC', 'Gaia survey image source or credit changed.');
  requireCondition(image.license === 'CC BY-SA 3.0 IGO' && image.licenseUrl === 'https://creativecommons.org/licenses/by-sa/3.0/igo/', 'Gaia survey image license changed.');
  requireCondition(image.width === 1500 && image.height === 750 && image.bytes === 146616, 'Gaia survey image dimensions or byte count changed.');
  requireCondition(typeof image.sha256 === 'string' && /^[a-f0-9]{64}$/.test(image.sha256), 'Gaia survey image needs a SHA-256 hash.');
  requireCondition(image.projection === 'Hammer' && image.coordinateFrame === 'Galactic' && image.release === 'Gaia EDR3', 'Gaia survey image projection, frame, or release changed.');
  for (const field of ['sourceUrl', 'sourcePage', 'explanationPage', 'orientation', 'dr3Applicability', 'contentPolicy']) requireCondition(typeof image[field] === 'string' && image[field], `Missing Gaia survey image policy: ${field}.`);
  const selection = raw.selection as Record<string, unknown> | undefined;
  requireCondition(selection && typeof selection === 'object', 'Missing Gaia survey selection contract.');
  requireCondition(selection.sourceSnapshot === GAIA_NEIGHBOURHOOD.schema && selection.rowCount === GAIA_NEIGHBOURHOOD.rowCount, 'Gaia survey selection is detached from its retained snapshot.');
  requireCondition(selection.referenceEpoch === 'J2016.0' && selection.timeScale === 'TCB' && selection.observer === 'Sun' && selection.status === 'DERIVED', 'Gaia survey reference semantics changed.');
  requireCondition(selection.skyRegionFilter === 'NONE', 'Gaia survey sky-region-filter disclosure changed.');
  for (const field of ['pointPolicy', 'fixedContextPolicy', 'completenessPolicy']) requireCondition(typeof selection[field] === 'string' && selection[field], `Missing Gaia survey selection policy: ${field}.`);
  return raw as unknown as GaiaSurveyContextContract;
}

export const GAIA_SURVEY_CONTEXT = parseGaiaSurveyContext(manifest);

const DEG_TO_RAD = Math.PI / 180;

/** Hammer equal-area projection registered to ESA's 2:1 Galactic all-sky image. */
export function galacticHammerPixel(lDeg: number, bDeg: number): { x: number; y: number } {
  requireCondition(Number.isFinite(lDeg) && lDeg >= 0 && lDeg < 360, 'Galactic longitude must be finite in [0, 360).');
  requireCondition(Number.isFinite(bDeg) && bDeg >= -90 && bDeg <= 90, 'Galactic latitude must be finite in [−90, 90].');
  const longitude = ((lDeg + 180) % 360 - 180) * DEG_TO_RAD;
  const latitude = bDeg * DEG_TO_RAD;
  const cosLatitude = Math.cos(latitude);
  const denominator = Math.sqrt(1 + cosLatitude * Math.cos(longitude / 2));
  const halfWidth = GAIA_SURVEY_CONTEXT.image.width / 2;
  const halfHeight = GAIA_SURVEY_CONTEXT.image.height / 2;
  return {
    // Longitude increases left in the ESA image; north remains up.
    x: halfWidth - halfWidth * cosLatitude * Math.sin(longitude / 2) / denominator,
    y: halfHeight - halfHeight * Math.sin(latitude) / denominator,
  };
}

/** Fixed J2016.0 heliocentric reference selection; deliberately independent of selected time and observer. */
export const GAIA_SURVEY_POINTS = GAIA_NEIGHBOURHOOD.stars.map((star) => {
  const { l, b } = icrsToGalactic(star.ra, star.dec);
  return { sourceId: star.source_id, l, b, ...galacticHammerPixel(l, b) };
});
