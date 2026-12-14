import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Home, Map as MapIcon, Maximize2, Orbit, Share2 } from 'lucide-react';
import Scene from './components/Scene';
import StaticScene from './components/StaticScene';
import SearchPanel from './components/SearchPanel';
import EvidencePanel from './components/EvidencePanel';
import WonderPanel from './components/WonderPanel';
import JourneysPanel from './components/JourneysPanel';
import OrbitalFingerprint from './components/OrbitalFingerprint';
import ShareDialog from './components/ShareDialog';
import StoryShareDialog from './components/StoryShareDialog';
import StoryMomentControls from './components/StoryMomentControls';
import Expedition from './components/Expedition';
import DiscoveryFootprints from './components/DiscoveryFootprints';
import type { Catalogue, ExperienceName, JourneyState, PlanetRow, Provenance, ShareTemplate, TraceabilityCatalogue, ViewName } from './types';
import { parseCatalogue } from './lib/catalogue';
import { parseTraceability, validateTraceability } from './lib/traceability';
import { DEFAULT_JOURNEY, parseJourney, updateBrowserUrl } from './lib/urlState';
import { formatValue, generateWorld, systemArchitecture } from './lib/world';
import { SOLAR_SNAPSHOT, lookBackGeometry } from './lib/goldenPath';
import { GAIA_NEIGHBOURHOOD, formatGaiaTime, type GaiaObserver, type GaiaStar } from './lib/gaia';
import { ISS_EXPEDITION } from './lib/iss';
import { MOON_EXPEDITION } from './lib/moon';
import { LOOKING_BACK, THE_MOVING_SKY, storyDefinition, storyMoment, type StoryName, type StoryStep } from './lib/stories';

function positionLabel(view: ViewName, planet: PlanetRow | null, gaiaYearOffset: number, gaiaObserver: GaiaObserver, story: StoryName | null, storyStep: StoryStep | null): string {
  if (story && storyStep) {
    const definition = storyDefinition(story);
    return `${definition.title} / moment ${storyStep} of ${definition.moments.length} / ${storyMoment(story, storyStep).shortLabel}`;
  }
  if (view === 'system') return planet?.hostname ?? 'Exoplanet system';
  if (view === 'planet') return planet ? `${planet.pl_name} / portrait` : 'Planet portrait';
  if (view === 'lookback') return `Looking home / ${planet?.hostname ?? 'unknown host'}`;
  return {
    earth: 'Earth / you are here',
    solar: 'Solar System / selected epoch',
    neighbourhood: `${gaiaObserver === 'barnard' ? 'Barnard’s Star observer' : 'Gaia neighbourhood'} / ${formatGaiaTime(gaiaYearOffset)}`,
    atlas: 'Observed sky / archive snapshot',
    system: 'Exoplanet system',
    planet: 'Planet portrait',
    lookback: 'Looking home',
  }[view];
}

export default function App() {
  const [journey, setJourney] = useState<JourneyState>(() => parseJourney(window.location.search));
  const journeyRef = useRef(journey);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [provenance, setProvenance] = useState<Provenance | null>(null);
  const [traceability, setTraceability] = useState<TraceabilityCatalogue | null>(null);
  const [traceProvenance, setTraceProvenance] = useState<Provenance | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [journeysOpen, setJourneysOpen] = useState(false);
  const [storyShareOpen, setStoryShareOpen] = useState(false);
  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  const [selectedGaia, setSelectedGaia] = useState<GaiaStar | null>(null);
  const [solarApproach, setSolarApproach] = useState<string | null>(null);
  const [solarPlaying, setSolarPlaying] = useState(false);
  const [solarPlaybackRate, setSolarPlaybackRate] = useState(1);
  const [solarReadoutEpoch, setSolarReadoutEpoch] = useState(journey.solarEpoch);
  const solarEpochRef = useRef(journey.solarEpoch);
  const [fitRequest, setFitRequest] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [lowPower] = useState(() => window.innerWidth < 700 || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4));

  const navigate = useCallback((patch: Partial<JourneyState>, mode: 'push' | 'replace' = 'push') => {
    const viewChanged = Boolean(patch.view && patch.view !== journeyRef.current.view);
    const next = { ...journeyRef.current, ...(viewChanged ? { story: null, storyStep: null } : {}), ...patch };
    setStoryShareOpen(false);
    if (viewChanged) {
      setSelectedGaia(null);
      setSolarApproach(null);
    }
    journeyRef.current = next;
    setJourney(next);
    updateBrowserUrl(next, mode);
  }, []);

  const commitSolarEpoch = useCallback((solarEpoch: string) => {
    solarEpochRef.current = solarEpoch;
    setSolarReadoutEpoch(solarEpoch);
    if (journeyRef.current.view === 'solar' && journeyRef.current.solarEpoch !== solarEpoch) navigate({ solarEpoch }, 'replace');
  }, [navigate]);

  const selectSolarEpoch = useCallback((solarEpoch: string) => {
    setSolarPlaying(false);
    solarEpochRef.current = solarEpoch;
    setSolarReadoutEpoch(solarEpoch);
    navigate({ solarEpoch }, 'replace');
  }, [navigate]);

  const selectGaiaYearOffset = useCallback((gaiaYearOffset: number) => {
    const leavesMovingSky = journeyRef.current.story === THE_MOVING_SKY;
    navigate({ gaiaYearOffset, ...(leavesMovingSky ? { story: null, storyStep: null } : {}) }, leavesMovingSky ? 'push' : 'replace');
  }, [navigate]);

  const selectGaiaObserver = useCallback((gaiaObserver: GaiaObserver) => {
    setSelectedGaia(null);
    navigate({ gaiaObserver, story: null, storyStep: null });
  }, [navigate]);

  const selectStoryStep = useCallback((storyStep: StoryStep) => {
    const story = journeyRef.current.story;
    if (!story) return;
    const moment = storyMoment(story, storyStep);
    setSelectedGaia(null);
    setSolarPlaying(false);
    navigate({
      view: moment.view,
      story,
      storyStep,
      solarEpoch: moment.view === 'solar' ? solarEpochRef.current : journeyRef.current.solarEpoch,
      issEpoch: null,
      moonEpoch: null,
      gaiaYearOffset: moment.gaiaYearOffset ?? journeyRef.current.gaiaYearOffset,
      gaiaObserver: moment.observer,
      planetName: moment.planetName ?? null,
      origin: 'neighbourhood',
      experience: 'wonder',
      evidenceOpen: false,
      shareTemplate: null,
      camera: DEFAULT_JOURNEY.camera,
    });
  }, [navigate]);

  const selectGalacticFrame = useCallback((galacticFrame: boolean) => {
    navigate({ galacticFrame });
  }, [navigate]);

  const changeIssEpoch = useCallback((issEpoch: string | null) => {
    const boundary = issEpoch === null || journeyRef.current.issEpoch === null;
    navigate({ issEpoch, moonEpoch: null }, boundary ? 'push' : 'replace');
  }, [navigate]);

  const changeMoonEpoch = useCallback((moonEpoch: string | null) => {
    const boundary = moonEpoch === null || journeyRef.current.moonEpoch === null;
    navigate({ moonEpoch, issEpoch: null }, boundary ? 'push' : 'replace');
  }, [navigate]);

  useEffect(() => {
    if (journeyRef.current.story === THE_MOVING_SKY || journeyRef.current.story === LOOKING_BACK) updateBrowserUrl(journeyRef.current);
  }, []);

  useEffect(() => {
    setSolarPlaying(false);
  }, [journey.view, reducedMotion]);

  useEffect(() => {
    if (journey.view !== 'atlas') setDiscoveryOpen(false);
  }, [journey.view]);

  useEffect(() => {
    const popstate = () => {
      const next = parseJourney(window.location.search);
      journeyRef.current = next;
      solarEpochRef.current = next.solarEpoch;
      setSolarReadoutEpoch(next.solarEpoch);
      setSolarPlaying(false);
      setSolarApproach(null);
      setSelectedGaia(null);
      setStoryShareOpen(false);
      setJourneysOpen(false);
      setJourney(next);
    };
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motionChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    window.addEventListener('popstate', popstate);
    motion.addEventListener('change', motionChange);
    return () => { window.removeEventListener('popstate', popstate); motion.removeEventListener('change', motionChange); };
  }, []);

  useEffect(() => {
    if (!solarApproach) return;
    const returnFromApproach = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSolarApproach(null);
    };
    window.addEventListener('keydown', returnFromApproach);
    return () => window.removeEventListener('keydown', returnFromApproach);
  }, [solarApproach]);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/pscomppars.json`).then((response) => { if (!response.ok) throw new Error(`Catalogue request failed (${response.status}).`); return response.json(); }),
      fetch(`${import.meta.env.BASE_URL}data/provenance.json`).then((response) => { if (!response.ok) throw new Error(`Provenance request failed (${response.status}).`); return response.json(); }),
      fetch(`${import.meta.env.BASE_URL}data/pscomppars-traceability.json`).then((response) => { if (!response.ok) throw new Error(`Traceability request failed (${response.status}).`); return response.json(); }),
      fetch(`${import.meta.env.BASE_URL}data/traceability-provenance.json`).then((response) => { if (!response.ok) throw new Error(`Traceability provenance request failed (${response.status}).`); return response.json(); }),
    ]).then(([raw, source, traceRaw, traceSource]: [unknown, Provenance, unknown, Provenance]) => {
      if (!active) return;
      const parsed = parseCatalogue(raw);
      const parsedTrace = parseTraceability(traceRaw);
      if (parsed.planets.length !== source.rowCount) throw new Error(`Snapshot integrity mismatch: ${parsed.planets.length} rows loaded, ${source.rowCount} expected.`);
      if (parsedTrace.rows.length !== traceSource.rowCount) throw new Error(`Traceability snapshot integrity mismatch: ${parsedTrace.rows.length} rows loaded, ${traceSource.rowCount} expected.`);
      validateTraceability(parsed, parsedTrace);
      setCatalogue(parsed);
      setProvenance(source);
      setTraceability(parsedTrace);
      setTraceProvenance(traceSource);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'The catalogue could not be read.');
    });
    return () => { active = false; };
  }, [loadAttempt]);

  const selected = journey.planetName && catalogue ? catalogue.byName.get(journey.planetName) ?? null : null;
  const siblings = useMemo(() => selected && catalogue ? catalogue.systems.get(selected.hostname) ?? [selected] : [], [catalogue, selected]);
  const world = selected ? generateWorld(selected) : null;
  const architecture = selected ? systemArchitecture(selected) : null;
  const canLookBack = selected ? lookBackGeometry(selected) !== null : false;

  useEffect(() => {
    if (catalogue && journey.planetName && !selected) {
      setToast(`“${journey.planetName}” is not in this catalogue snapshot.`);
      navigate({ view: 'atlas', planetName: null, experience: 'wonder', evidenceOpen: false, shareTemplate: null }, 'replace');
    }
  }, [catalogue, journey.planetName, selected, navigate]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  function goToView(view: ViewName) {
    if (view === 'lookback' && selected && !lookBackGeometry(selected)) {
      setToast('This snapshot has no complete archive position for the selected host.');
      return;
    }
    const retainsWorld = selected && (view === 'system' || view === 'planet' || view === 'lookback');
    if ((view === 'system' || view === 'planet' || view === 'lookback') && !retainsWorld) return;
    const solarEpoch = journeyRef.current.view === 'solar' ? solarEpochRef.current : journeyRef.current.solarEpoch;
    solarEpochRef.current = solarEpoch;
    setSolarReadoutEpoch(solarEpoch);
    setSolarPlaying(false);
    navigate({
      view,
      solarEpoch,
      issEpoch: null,
      moonEpoch: null,
      planetName: retainsWorld ? selected.pl_name : null,
      origin: view === 'atlas' ? 'atlas' : view === 'neighbourhood' ? 'neighbourhood' : journeyRef.current.origin,
      experience: 'wonder',
      evidenceOpen: false,
      shareTemplate: null,
      story: null,
      storyStep: null,
      camera: view === 'planet' && retainsWorld ? journeyRef.current.camera : DEFAULT_JOURNEY.camera,
    });
  }

  function goToAtlas() {
    goToView('atlas');
  }

  function startStory(story: StoryName) {
    const moment = storyMoment(story, 1);
    const solarEpoch = DEFAULT_JOURNEY.solarEpoch;
    solarEpochRef.current = solarEpoch;
    setJourneysOpen(false);
    setStoryShareOpen(false);
    setSelectedGaia(null);
    setSolarPlaying(false);
    setSolarReadoutEpoch(solarEpoch);
    navigate({
      view: moment.view,
      story,
      storyStep: 1,
      solarEpoch,
      gaiaYearOffset: moment.gaiaYearOffset ?? 0,
      gaiaObserver: moment.observer,
      galacticFrame: false,
      planetName: moment.planetName ?? null,
      origin: 'neighbourhood',
      experience: 'wonder',
      evidenceOpen: false,
      shareTemplate: null,
      issEpoch: null,
      moonEpoch: null,
      camera: DEFAULT_JOURNEY.camera,
    });
  }

  function handleBoundaryTravel(direction: 'out' | 'in') {
    const view = journeyRef.current.view;
    // Deliberate gesture past a place boundary follows the same journey
    // transition as the equivalent explicit control.
    if (direction === 'out' && view === 'earth') goToView('solar');
    else if (direction === 'out' && view === 'solar') goToView('neighbourhood');
    else if (direction === 'in' && view === 'neighbourhood') goToView('solar');
  }

  function selectPlanet(planet: PlanetRow) {
    const current = journeyRef.current;
    setJourneysOpen(false);
    if (current.view === 'system' && current.planetName === planet.pl_name) {
      goToView('planet');
      return;
    }
    const origin = current.view === 'atlas' ? 'atlas' : current.planetName ? current.origin : 'neighbourhood';
    navigate({ view: 'system', planetName: planet.pl_name, origin, experience: 'wonder', evidenceOpen: false, shareTemplate: null, story: null, storyStep: null, camera: DEFAULT_JOURNEY.camera });
  }

  function goBack() {
    if (journey.view === 'planet') goToView('system');
    else if (journey.origin === 'atlas') goToAtlas();
    else goToView('neighbourhood');
  }

  function openExperience(experience: ExperienceName) {
    const story = experience === journeyRef.current.experience ? journeyRef.current.story : null;
    const storyStep = story ? journeyRef.current.storyStep : null;
    if (experience === 'observatory') navigate({ view: 'planet', experience, evidenceOpen: true, shareTemplate: null, story, storyStep });
    else navigate({ experience, evidenceOpen: false, shareTemplate: null, story, storyStep });
  }

  function openShare() {
    if (!selected) return;
    navigate({ shareTemplate: 'portrait', evidenceOpen: false, story: null, storyStep: null });
  }

  function closeShare() {
    navigate({ shareTemplate: null, evidenceOpen: journeyRef.current.experience === 'observatory' }, 'replace');
  }

  function changeShareTemplate(shareTemplate: ShareTemplate) {
    navigate({ shareTemplate, evidenceOpen: false }, 'replace');
  }

  const hasWorld = journey.view === 'system' || journey.view === 'planet';
  const currentStoryMoment = journey.story && journey.storyStep ? storyMoment(journey.story, journey.storyStep) : null;
  const worldStoryMoment = currentStoryMoment && (journey.view === 'system' || journey.view === 'planet') && currentStoryMoment.view === journey.view ? currentStoryMoment : null;
  const systemStoryMoment = journey.view === 'system' ? worldStoryMoment : null;
  const planetStoryMoment = journey.view === 'planet' ? worldStoryMoment : null;
  const issActive = journey.view === 'earth' && journey.issEpoch !== null;
  const moonActive = journey.view === 'earth' && journey.moonEpoch !== null;
  const earthExpeditionActive = issActive || moonActive;
  const sourceUrl = issActive ? ISS_EXPEDITION.source.requestUrl : moonActive ? MOON_EXPEDITION.source.url : journey.view === 'neighbourhood' ? GAIA_NEIGHBOURHOOD.source.catalogueDocumentation : journey.view === 'solar' ? SOLAR_SNAPSHOT.source.url : provenance?.sourceUrl;
  const sourceLabel = issActive ? 'CT / OMM' : moonActive || journey.view === 'solar' ? `AE / ${SOLAR_SNAPSHOT.source.version}` : journey.view === 'neighbourhood' ? 'GAIA / DR3' : 'NASA / TAP';

  return (
    <main className={`app view-${journey.view} experience-${journey.experience} ${earthExpeditionActive ? 'earth-expedition-active' : ''} ${sceneReady ? 'scene-ready' : ''}`} data-view={journey.view} data-story={journey.story ?? undefined} data-story-step={journey.storyStep ?? undefined}>
      <div className="scene-poster" aria-hidden="true"><span /><span /><span /></div>
      {catalogue && !sceneFailed && (
        <Scene
          catalogue={catalogue}
          view={journey.view}
          planet={selected}
          cameraState={journey.camera}
          solarEpoch={journey.solarEpoch}
          solarPlaying={solarPlaying}
          solarPlaybackRate={solarPlaybackRate}
          solarApproach={solarApproach}
          fitRequest={fitRequest}
          issEpoch={journey.issEpoch}
          moonEpoch={journey.moonEpoch} gaiaYearOffset={journey.gaiaYearOffset} gaiaObserver={journey.gaiaObserver} galacticFrame={journey.galacticFrame}
          reducedMotion={reducedMotion}
          lowPower={lowPower}
          onSelect={selectPlanet}
          onGaiaSelect={setSelectedGaia}
          onSolarApproach={setSolarApproach}
          onCameraChange={(camera) => navigate({ camera }, 'replace')}
          onSolarPlaybackFrame={(epoch) => { solarEpochRef.current = epoch; }}
          onSolarPlaybackReadout={setSolarReadoutEpoch}
          onSolarPlaybackCommit={(epoch) => { setSolarPlaying(false); commitSolarEpoch(epoch); }}
          onBoundaryTravel={handleBoundaryTravel}
          onReady={() => setSceneReady(true)}
          onFailure={() => { setSceneFailed(true); setSceneReady(true); }}
        />
      )}
      {catalogue && sceneFailed && <StaticScene catalogue={catalogue} view={journey.view} planet={selected} solarEpoch={journey.solarEpoch} solarApproach={solarApproach} issEpoch={journey.issEpoch} moonEpoch={journey.moonEpoch} gaiaYearOffset={journey.gaiaYearOffset} gaiaObserver={journey.gaiaObserver} galacticFrame={journey.galacticFrame} onSelect={selectPlanet} onGaiaSelect={setSelectedGaia} />}
      <div className="scene-vignette" aria-hidden="true" />

      <header className="app-header">
        <button className="brand" onClick={() => goToView('earth')} aria-label="Other Worlds — return to Earth">
          <Orbit size={25} strokeWidth={1.25} />
          <span>OTHER<br />WORLDS</span>
        </button>
        <div className="journey-position" aria-live="polite">{issActive ? 'Earth / ISS selected epoch' : moonActive ? 'Earth / Moon selected epoch' : journey.view === 'solar' && solarApproach ? `Solar System / close study / ${solarApproach}` : positionLabel(journey.view, selected, journey.gaiaYearOffset, journey.gaiaObserver, journey.story, journey.storyStep)}</div>
        <nav className="header-actions" aria-label="View actions">
          {hasWorld && selected && <button className="text-button evidence-open" onClick={() => openExperience('observatory')}>Evidence</button>}
          {hasWorld && selected && <button className="icon-button" onClick={openShare} aria-label="Share this world"><Share2 size={18} /></button>}
          {sourceUrl && <a className="source-link" href={sourceUrl} target="_blank" rel="noreferrer">{sourceLabel} <ArrowUpRight size={14} /></a>}
        </nav>
      </header>

      {!catalogue && !loadError && (
        <section className="loading-state" aria-live="polite">
          <Orbit size={34} strokeWidth={1} />
          <h1>Opening our place in the universe</h1>
          <p>Reading the included NASA Exoplanet Archive snapshot…</p>
          <span className="loading-line" />
        </section>
      )}

      {loadError && (
        <section className="error-state" role="alert">
          <span className="section-label">DATA CONNECTION INTERRUPTED</span>
          <h1>The atlas could not be opened.</h1>
          <p>{loadError}</p>
          <button className="primary-button" onClick={() => setLoadAttempt((value) => value + 1)}>Try the snapshot again <ArrowRight size={17} /></button>
          <a href="https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html" target="_blank" rel="noreferrer">Check the NASA TAP documentation <ArrowUpRight size={14} /></a>
        </section>
      )}

      {catalogue && <Expedition catalogue={catalogue} view={journey.view} planet={selected} gaiaStar={selectedGaia} solarEpoch={solarReadoutEpoch} solarApproach={solarApproach} issEpoch={journey.issEpoch} moonEpoch={journey.moonEpoch} gaiaYearOffset={journey.gaiaYearOffset} gaiaObserver={journey.gaiaObserver} galacticFrame={journey.galacticFrame} story={journey.story} storyStep={journey.storyStep} solarPlaying={solarPlaying} solarPlaybackRate={solarPlaybackRate} reducedMotion={reducedMotion} staticMode={sceneFailed} onView={goToView} onSelect={selectPlanet} onGaiaSelect={setSelectedGaia} onSolarApproach={setSolarApproach} onSolarEpoch={selectSolarEpoch} onIssEpoch={changeIssEpoch} onMoonEpoch={changeMoonEpoch} onGaiaYearOffset={selectGaiaYearOffset} onGaiaObserver={selectGaiaObserver} onGalacticFrame={selectGalacticFrame} onStoryStart={() => startStory('you-are-here')} onStoryStep={selectStoryStep} onStoryExit={() => navigate({ story: null, storyStep: null })} onStoryShare={() => setStoryShareOpen(true)} onSolarPlayingChange={setSolarPlaying} onSolarPlaybackRateChange={setSolarPlaybackRate} />}
      {catalogue && !sceneFailed && (journey.view === 'earth' || journey.view === 'solar' || journey.view === 'system') && (
        <button className="scene-fit" onClick={() => { setSolarApproach(null); setFitRequest((request) => request + 1); }} aria-label={journey.view === 'system' ? `Fit ${selected?.hostname ?? 'system'} system` : journey.view === 'earth' ? 'Fit Earth' : 'Fit Solar System'} title="Fit the whole place in the usable view">
          <Maximize2 size={15} /><span>Fit place</span>
        </button>
      )}

      {catalogue && journey.view === 'atlas' && (
        <>
          <section className="atlas-intro">
            <span className="section-label">Exoplanet field atlas / 26 Nov 2026 snapshot</span>
            <h1>The sky is full<br />of <em>places.</em></h1>
            <p>A preserved NASA snapshot.<br />Not a live or complete current census.</p>
            <div className="catalogue-count"><strong>{catalogue.planets.length.toLocaleString('en-US')}</strong> worlds <span /> <strong>{catalogue.systems.size.toLocaleString('en-US')}</strong> systems</div>
            <button className="discovery-open text-button" onClick={() => setDiscoveryOpen(true)} aria-haspopup="dialog"><MapIcon size={15} />Map discovery footprints</button>
            <button className="journeys-open text-button" onClick={() => setJourneysOpen(true)}><BookOpen size={15} />Follow a curated journey</button>
            <button className="atlas-return text-button" onClick={() => goToView('neighbourhood')}><ArrowLeft size={15} />Back to the golden journey</button>
          </section>
          <SearchPanel catalogue={catalogue} query={journey.query} filter={journey.filter} onQuery={(query) => navigate({ query }, 'replace')} onFilter={(filter) => navigate({ filter }, 'replace')} onSelect={selectPlanet} />
          <div className="atlas-hint"><span className="mouse-mark" />Drag to orbit · Scroll to travel<br /><small>Select a light or find a world</small></div>
        </>
      )}

      {catalogue && selected && hasWorld && world && (
        <>
          <section className={`world-intro${worldStoryMoment ? ' story-active' : ''}`} data-system-architecture={journey.view === 'system' ? architecture?.kind : undefined} data-story-step={worldStoryMoment?.step}>
            <button className="back-button story-exit" onClick={() => worldStoryMoment ? navigate({ story: null, storyStep: null }) : goBack()}><ArrowLeft size={16} />{worldStoryMoment ? 'Leave the story' : journey.view === 'planet' ? 'Back to the system' : journey.origin === 'atlas' ? 'Back to the observed sky' : 'Back to nearby suns'}</button>
            <nav className="experience-nav" aria-label="Interpretation mode">
              {(['wonder', 'observatory'] as ExperienceName[]).map((experience) => (
                <button key={experience} className={journey.experience === experience ? 'active' : ''} aria-pressed={journey.experience === experience} onClick={() => openExperience(experience)}>{experience === 'wonder' ? 'Wonder' : 'Observatory'}</button>
              ))}
            </nav>
            <span className="section-label">{worldStoryMoment && journey.story ? `${storyDefinition(journey.story).title} / moment ${worldStoryMoment.step} of ${storyDefinition(journey.story).moments.length} · ${selected.hostname}` : journey.view === 'planet' ? `${world.kindLabel} / DERIVED CLASS` : `${siblings.length} CATALOGUED ${siblings.length === 1 ? 'WORLD' : 'WORLDS'} / ${selected.hostname}`}</span>
            <h1>{worldStoryMoment ? <>{worldStoryMoment.title[0]}<br /><em>{worldStoryMoment.title[1]}</em></> : journey.view === 'planet' ? selected.pl_name : selected.hostname}</h1>
            {worldStoryMoment ? <p>{worldStoryMoment.body}</p> : journey.view === 'system' ? <p><span className="system-architecture-line">{architecture?.kind === 'single-star' ? `One star. ${siblings.length} catalogued worlds.` : architecture?.kind === 'circumbinary' ? `Two stars. ${selected.pl_name} orbits the binary.` : architecture?.kind === 'multi-star' ? `Archive reports ${architecture.starCount} bound stars. Companion geometry is not reconstructed.` : 'The archive leaves this system’s architecture incomplete; no companion geometry is reconstructed.'}</span><br />Now inspecting <strong>{selected.pl_name}</strong><br />{formatValue(selected.sy_dist, 'pc')} from Earth · discovered {formatValue(selected.disc_year)}</p> : <p>A portrait shaped by evidence.<br />A world that remains, in part, imagined.</p>}
            <div className="world-facts">
              <div><span>Radius</span><strong>{formatValue(selected.pl_rade, 'R⊕')}</strong></div>
              <div><span>Equilibrium</span><strong>{formatValue(selected.pl_eqt, 'K', 0)}</strong></div>
              <div><span>Orbital period</span><strong>{formatValue(selected.pl_orbper, 'days')}</strong></div>
            </div>
          </section>

          {journey.view === 'system' && (
            <>
              <div className="system-fingerprint"><OrbitalFingerprint planets={siblings} /></div>
              <div className={`system-actions${systemStoryMoment ? ' story-system-actions' : ''}`}>
                {systemStoryMoment && journey.story ? <StoryMomentControls story={journey.story} step={systemStoryMoment.step} onStep={selectStoryStep} onShare={() => setStoryShareOpen(true)} onHome={() => goToView('earth')} /> : <button className="primary-button" onClick={() => navigate({ view: 'planet', camera: DEFAULT_JOURNEY.camera, evidenceOpen: false, shareTemplate: null })}>Approach {selected.pl_name} <ArrowRight size={18} /></button>}
                <span>{architecture?.kind === 'circumbinary' ? 'Archive planet orbit · compressed radii · companion marker, separation & phases imagined' : architecture?.kind === 'single-star' ? 'Archive orbit fields · compressed radii · illustrative phases' : 'Compressed orbital display · companions not reconstructed · phases illustrative'}</span>
              </div>
              <div className="sibling-rail" aria-label={`Worlds in the ${selected.hostname} system`}>
                {siblings.map((planet) => (
                  <button key={planet.pl_name} className={planet.pl_name === selected.pl_name ? 'active' : ''} aria-label={`${planet.pl_name}. Archive orbit fields; illustrative phase.`} aria-pressed={planet.pl_name === selected.pl_name} onClick={() => selectPlanet(planet)}><span style={{ background: generateWorld(planet).palette[1] }} />{planet.pl_name.replace(selected.hostname, '').trim() || planet.pl_name}</button>
                ))}
              </div>
            </>
          )}

          {journey.view === 'planet' && journey.experience === 'wonder' && <WonderPanel planet={selected} onOpenEvidence={() => openExperience('observatory')} />}

          {journey.view === 'planet' && (
            <div className={`planet-actions${planetStoryMoment ? ' story-planet-actions' : ''}`}>
              {planetStoryMoment && journey.story ? <StoryMomentControls story={journey.story} step={planetStoryMoment.step} onStep={selectStoryStep} onShare={() => setStoryShareOpen(true)} onHome={() => goToView('earth')} /> : <>
                <button className="primary-button" onClick={() => openExperience('observatory')}>Inspect the evidence <ArrowRight size={18} /></button>
                <div className="planet-secondary-actions">
                  <button className="text-button lookback-open" onClick={() => goToView('lookback')} disabled={!canLookBack} title={canLookBack ? 'Face the Sun and Earth from this host' : 'Complete archive geometry unavailable'}><Home size={16} />Look back toward home</button>
                  <button className="text-button" onClick={openShare}><Share2 size={16} />Share this world</button>
                </div>
              </>}
              <span>Illustrative {world.surface === 'terrain' ? 'terrain' : 'atmosphere'} · seed {world.seed}</span>
            </div>
          )}
        </>
      )}

      {catalogue && provenance && selected && journey.shareTemplate && (
        <ShareDialog planet={selected} siblings={siblings} journey={journey} provenance={provenance} template={journey.shareTemplate} onTemplateChange={changeShareTemplate} onClose={closeShare} />
      )}
      {catalogue && provenance && traceability && traceProvenance && selected && journey.evidenceOpen && (
        <EvidencePanel planet={selected} catalogue={catalogue} provenance={provenance} traceProvenance={traceProvenance} trace={traceability.byName.get(selected.pl_name) ?? null} onClose={() => navigate({ experience: 'wonder', evidenceOpen: false, shareTemplate: null }, 'replace')} />
      )}
      {catalogue && journeysOpen && <JourneysPanel catalogue={catalogue} onSelect={selectPlanet} onStartStory={startStory} onClose={() => setJourneysOpen(false)} />}
      {catalogue && journey.view === 'atlas' && discoveryOpen && <DiscoveryFootprints catalogue={catalogue} onClose={() => setDiscoveryOpen(false)} />}
      {catalogue && journey.story && journey.storyStep && storyShareOpen && <StoryShareDialog journey={journey} onClose={() => setStoryShareOpen(false)} />}

      {sceneFailed && !journey.shareTemplate && !journey.evidenceOpen && !storyShareOpen && !discoveryOpen && !journeysOpen && <div className="fallback-notice" role="status">3D is unavailable. Still reconstructions are active; the full journey remains accessible.</div>}
      {toast && <div className="toast" role="status">{toast}</div>}
      <div key={`${journey.view}-${selected?.pl_name ?? 'home'}`} className="journey-wipe" aria-hidden="true" />
    </main>
  );
}
