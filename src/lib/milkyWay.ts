import manifest from '../data/milky-way-context.json';

export interface MilkyWayContextContract {
  schema: 'other-worlds/milky-way-context-v1';
  title: string;
  status: 'IMAGINED';
  created: '2025-01';
  retrievedAt: string;
  image: {
    src: '/images/milky-way-gaia-2025-labelled.jpg';
    sourceUrl: string;
    sourcePage: string;
    annotationPage: string;
    limitationsPage: string;
    credit: 'ESA/Gaia/DPAC, Stefan Payne-Wardenaar';
    license: 'CC BY-SA 3.0 IGO';
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/igo/';
    width: 1000;
    height: 1000;
    bytes: 263800;
    sha256: string;
    orientation: 'FACE_ON';
    labels: 'SOURCE_RETAINED';
    modification: 'NONE';
  };
  subject: {
    solarSystemLocation: 'SOURCE_ANNOTATED';
    gaiaInformedModel: true;
    observedExteriorPhotograph: false;
    currentCameraFootprint: false;
    selectedTimeRendering: false;
    completeStructureSolution: false;
    proceduralStarfield: false;
    policy: string;
  };
  integration: {
    mount: 'GAIA_METHOD_ONLY';
    lazy: true;
    newView: false;
    newRenderer: false;
    runtimeRemoteAsset: false;
  };
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Fail closed if artwork, provenance, or imagined-exterior semantics drift. */
export function parseMilkyWayContext(input: unknown): MilkyWayContextContract {
  requireCondition(input && typeof input === 'object', 'Milky Way context is not an object.');
  const raw = input as Record<string, unknown>;
  requireCondition(raw.schema === 'other-worlds/milky-way-context-v1', 'Unexpected Milky Way context schema.');
  requireCondition(raw.status === 'IMAGINED', 'Milky Way exterior artwork must remain explicitly imagined.');
  requireCondition(raw.created === '2025-01' && typeof raw.title === 'string' && raw.title, 'Milky Way artwork date or title changed.');
  requireCondition(typeof raw.retrievedAt === 'string' && !Number.isNaN(Date.parse(raw.retrievedAt)), 'Milky Way artwork needs a valid retrieval instant.');

  const image = raw.image as Record<string, unknown> | undefined;
  requireCondition(image && typeof image === 'object', 'Missing Milky Way image contract.');
  requireCondition(image.src === '/images/milky-way-gaia-2025-labelled.jpg', 'Milky Way artwork must use the preserved local asset.');
  requireCondition(image.credit === 'ESA/Gaia/DPAC, Stefan Payne-Wardenaar' && image.license === 'CC BY-SA 3.0 IGO', 'Milky Way attribution or license changed.');
  requireCondition(image.licenseUrl === 'https://creativecommons.org/licenses/by-sa/3.0/igo/', 'Milky Way license URL changed.');
  requireCondition(image.width === 1000 && image.height === 1000 && image.bytes === 263800, 'Milky Way artwork dimensions or byte count changed.');
  requireCondition(typeof image.sha256 === 'string' && /^[a-f0-9]{64}$/.test(image.sha256), 'Milky Way artwork needs a SHA-256 hash.');
  requireCondition(image.orientation === 'FACE_ON' && image.labels === 'SOURCE_RETAINED' && image.modification === 'NONE', 'Milky Way orientation, source labels, or unmodified-image contract changed.');
  for (const field of ['sourceUrl', 'sourcePage', 'annotationPage', 'limitationsPage']) {
    requireCondition(typeof image[field] === 'string' && (image[field] as string).startsWith('https://'), `Missing Milky Way HTTPS source: ${field}.`);
  }

  const subject = raw.subject as Record<string, unknown> | undefined;
  requireCondition(subject && typeof subject === 'object', 'Missing Milky Way subject contract.');
  requireCondition(subject.solarSystemLocation === 'SOURCE_ANNOTATED' && subject.gaiaInformedModel === true, 'Milky Way Solar System annotation or Gaia-model provenance changed.');
  requireCondition(subject.observedExteriorPhotograph === false && subject.currentCameraFootprint === false && subject.selectedTimeRendering === false, 'Milky Way artwork cannot claim an observed, current-camera, or selected-time exterior view.');
  requireCondition(subject.completeStructureSolution === false && subject.proceduralStarfield === false, 'Milky Way structure or starfield limitations changed.');
  requireCondition(typeof subject.policy === 'string' && subject.policy.includes('educated guesses') && subject.policy.includes('No spacecraft'), 'Milky Way model limitations are incomplete.');

  const integration = raw.integration as Record<string, unknown> | undefined;
  requireCondition(integration && typeof integration === 'object', 'Missing Milky Way integration contract.');
  requireCondition(integration.mount === 'GAIA_METHOD_ONLY' && integration.lazy === true, 'Milky Way artwork must remain lazy inside the existing Gaia method.');
  requireCondition(integration.newView === false && integration.newRenderer === false && integration.runtimeRemoteAsset === false, 'Milky Way artwork cannot add a disconnected view, renderer, or remote runtime asset.');
  return raw as unknown as MilkyWayContextContract;
}

export const MILKY_WAY_CONTEXT = parseMilkyWayContext(manifest);
