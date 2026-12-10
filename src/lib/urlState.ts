import type { ExperienceName, FilterName, JourneyState, ShareTemplate, ViewName } from '../types';
import { DEFAULT_SOLAR_EPOCH, normalizeSolarEpoch } from './solarTime';
import { normalizeIssEpoch } from './iss';
import { normalizeMoonEpoch } from './moon';
import { normalizeGaiaObserver, normalizeGaiaYearOffset } from './gaia';
import { normalizeGalacticFrame } from './galactic';
import { normalizeStoryName, normalizeStoryStep, storyMoment, type StoryName } from './stories';

const VIEWS: ViewName[] = ['earth', 'solar', 'neighbourhood', 'atlas', 'system', 'planet', 'lookback'];
const FILTERS: FilterName[] = ['all', 'rocky', 'giants', 'temperate', 'transiting', 'nearby'];
const EXPERIENCES: ExperienceName[] = ['wonder', 'observatory'];
const SHARE_TEMPLATES: ShareTemplate[] = ['portrait', 'field-note', 'orbital-study'];

export const DEFAULT_JOURNEY: JourneyState = {
  view: 'earth',
  solarEpoch: DEFAULT_SOLAR_EPOCH,
  issEpoch: null,
  moonEpoch: null,
  gaiaYearOffset: 0,
  gaiaObserver: 'sun',
  galacticFrame: false,
  story: null,
  storyStep: null,
  planetName: null,
  origin: 'neighbourhood',
  filter: 'all',
  query: '',
  experience: 'wonder',
  evidenceOpen: false,
  camera: { azimuth: 0, elevation: 0.08 },
  shareTemplate: null,
};

function finiteParam(params: URLSearchParams, key: string, fallback: number): number {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function parseJourney(search: string): JourneyState {
  const params = new URLSearchParams(search);
  const viewParam = params.get('view') as ViewName | null;
  const filterParam = params.get('filter') as FilterName | null;
  const modeParam = params.get('mode');
  const requestedPlanetName = params.get('planet')?.trim() || null;
  const requestedView = viewParam && VIEWS.includes(viewParam) ? viewParam : 'earth';
  const ordinaryView: ViewName = requestedPlanetName
    ? requestedView === 'planet' || requestedView === 'lookback' ? requestedView : 'system'
    : requestedView === 'system' || requestedView === 'planet' || requestedView === 'lookback' ? 'earth' : requestedView;

  const requestedStory = params.getAll('story').length === 1 ? normalizeStoryName(params.get('story')) : null;
  const requestedStoryStep = requestedStory && params.getAll('storyStep').length <= 1 ? normalizeStoryStep(requestedStory, params.get('storyStep')) : null;
  const requestedMoment = requestedStory && requestedStoryStep ? storyMoment(requestedStory, requestedStoryStep) : null;
  const activeMoment = requestedMoment?.view === requestedView ? requestedMoment : null;
  const story: StoryName | null = activeMoment ? requestedStory : null;
  const storyStep = activeMoment ? requestedStoryStep : null;
  const view = activeMoment?.view ?? ordinaryView;
  const planetName = activeMoment
    ? activeMoment.planetName ?? null
    : requestedPlanetName && (view === 'system' || view === 'planet' || view === 'lookback') ? requestedPlanetName : null;

  const legacyEvidence = params.get('evidence') === '1';
  const legacyStudio = modeParam === 'studio';
  const experience: ExperienceName = !activeMoment && planetName && (modeParam === 'observatory' || legacyEvidence) ? 'observatory' : 'wonder';
  const shareParam = params.get('share') as ShareTemplate | null;
  const requestedShare = shareParam && SHARE_TEMPLATES.includes(shareParam) ? shareParam : legacyStudio ? 'portrait' : null;
  const shareTemplate = !activeMoment && planetName && (view === 'planet' || view === 'system') ? requestedShare : null;
  const issEpoch = !activeMoment && view === 'earth' && params.has('iss') ? normalizeIssEpoch(params.get('iss')) : null;
  return {
    view,
    solarEpoch: view === 'solar' ? normalizeSolarEpoch(params.get('epoch')) : DEFAULT_SOLAR_EPOCH,
    issEpoch,
    moonEpoch: !activeMoment && view === 'earth' && issEpoch === null && params.has('moon') ? normalizeMoonEpoch(params.get('moon')) : null,
    gaiaYearOffset: view === 'neighbourhood' ? activeMoment?.gaiaYearOffset ?? normalizeGaiaYearOffset(params.get('gaiaTime')) : 0,
    gaiaObserver: view === 'neighbourhood' ? activeMoment?.observer ?? normalizeGaiaObserver(params.get('gaiaObserver')) : 'sun',
    galacticFrame: view === 'neighbourhood' && normalizeGalacticFrame(params.get('galacticFrame')),
    story,
    storyStep,
    planetName,
    origin: activeMoment || params.get('from') !== 'atlas' ? 'neighbourhood' : 'atlas',
    filter: filterParam && FILTERS.includes(filterParam) ? filterParam : 'all',
    query: params.get('q')?.slice(0, 120) ?? '',
    experience,
    evidenceOpen: Boolean(!activeMoment && view === 'planet' && !shareTemplate && (legacyEvidence || experience === 'observatory')),
    camera: {
      azimuth: Math.max(-Math.PI * 2, Math.min(Math.PI * 2, finiteParam(params, 'az', 0))),
      elevation: Math.max(-1.2, Math.min(1.2, finiteParam(params, 'el', 0.08))),
    },
    shareTemplate,
  };
}

export function journeySearch(state: JourneyState): string {
  const params = new URLSearchParams();
  const requestedStory = normalizeStoryName(state.story);
  const requestedStep = requestedStory && state.storyStep !== null ? normalizeStoryStep(requestedStory, String(state.storyStep)) : null;
  const requestedMoment = requestedStory && requestedStep ? storyMoment(requestedStory, requestedStep) : null;
  const activeMoment = requestedMoment?.view === state.view ? requestedMoment : null;
  const story: StoryName | null = activeMoment ? requestedStory : null;
  const storyStep = activeMoment ? requestedStep : null;
  const view = activeMoment?.view ?? state.view;
  const planetName = activeMoment ? activeMoment.planetName ?? null : state.planetName;
  const gaiaObserver = activeMoment && view === 'neighbourhood' ? activeMoment.observer : normalizeGaiaObserver(state.gaiaObserver);
  const gaiaYearOffset = activeMoment?.gaiaYearOffset ?? state.gaiaYearOffset;
  if (planetName) params.set('planet', planetName);
  if (view !== 'earth') params.set('view', view);
  if (story) {
    params.set('story', story);
    params.set('storyStep', String(storyStep));
  }
  if (view === 'solar' && state.solarEpoch !== DEFAULT_SOLAR_EPOCH) params.set('epoch', normalizeSolarEpoch(state.solarEpoch));
  if (!story && view === 'earth' && state.issEpoch !== null) params.set('iss', normalizeIssEpoch(state.issEpoch));
  if (!story && view === 'earth' && state.issEpoch === null && state.moonEpoch !== null) params.set('moon', normalizeMoonEpoch(state.moonEpoch));
  if (view === 'neighbourhood' && gaiaYearOffset !== 0) params.set('gaiaTime', String(normalizeGaiaYearOffset(String(gaiaYearOffset))));
  if (view === 'neighbourhood' && gaiaObserver !== 'sun') params.set('gaiaObserver', gaiaObserver);
  if (view === 'neighbourhood' && state.galacticFrame) params.set('galacticFrame', '1');
  if (!story && planetName && state.origin === 'atlas') params.set('from', 'atlas');
  if (state.filter !== 'all') params.set('filter', state.filter);
  if (state.query) params.set('q', state.query);
  if (!story && planetName && state.experience !== 'wonder' && EXPERIENCES.includes(state.experience)) params.set('mode', state.experience);
  if (!story && state.evidenceOpen && !state.shareTemplate && view === 'planet' && state.experience !== 'observatory') params.set('evidence', '1');
  if (view === 'planet') {
    params.set('az', state.camera.azimuth.toFixed(3));
    params.set('el', state.camera.elevation.toFixed(3));
  }
  if (!story && planetName && (view === 'planet' || view === 'system') && state.shareTemplate && SHARE_TEMPLATES.includes(state.shareTemplate)) params.set('share', state.shareTemplate);
  const value = params.toString();
  return value ? `?${value}` : '';
}

export function updateBrowserUrl(state: JourneyState, mode: 'push' | 'replace' = 'replace'): void {
  const url = `${window.location.pathname}${journeySearch(state)}${window.location.hash}`;
  window.history[mode === 'push' ? 'pushState' : 'replaceState'](state, '', url);
}
