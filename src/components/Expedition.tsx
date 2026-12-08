import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Home, X } from 'lucide-react';
import type { Catalogue, PlanetRow, ViewName } from '../types';
import { GOLDEN_PLANET, VIEW_CONTEXT, lookBackGeometry, nearbyHosts, solarDisplayBodies } from '../lib/goldenPath';
import { GAIA_BY_ID, GAIA_NEIGHBOURHOOD, formatGaiaTime, gaiaObserverViewAt, gaiaVisibleStars, type GaiaObserver, type GaiaStar } from '../lib/gaia';
import { GALACTIC_FRAME, icrsToGalactic } from '../lib/galactic';
import { DEFAULT_ISS_EPOCH } from '../lib/iss';
import { DEFAULT_MOON_EPOCH } from '../lib/moon';
import { storyDefinition, storyMoment, type StoryName, type StoryStep } from '../lib/stories';
import StoryMomentControls from './StoryMomentControls';
import SolarTimeControls from './SolarTimeControls';
import GaiaTimeControls from './GaiaTimeControls';
import GaiaSurveyContext from './GaiaSurveyContext';
import MilkyWayContext from './MilkyWayContext';
import IssExpedition from './IssExpedition';
import MoonExpedition from './MoonExpedition';

interface ExpeditionProps {
  catalogue: Catalogue;
  view: ViewName;
  planet: PlanetRow | null;
  gaiaStar: GaiaStar | null;
  solarEpoch: string;
  solarApproach: string | null;
  issEpoch: string | null;
  moonEpoch: string | null;
  gaiaYearOffset: number;
  gaiaObserver: GaiaObserver;
  galacticFrame: boolean;
  story: StoryName | null;
  storyStep: StoryStep | null;
  solarPlaying: boolean;
  solarPlaybackRate: number;
  reducedMotion: boolean;
  staticMode: boolean;
  onView: (view: ViewName) => void;
  onSelect: (planet: PlanetRow) => void;
  onGaiaSelect: (star: GaiaStar | null) => void;
  onSolarApproach: (body: string | null) => void;
  onSolarEpoch: (epoch: string) => void;
  onIssEpoch: (epoch: string | null) => void;
  onMoonEpoch: (epoch: string | null) => void;
  onGaiaYearOffset: (offset: number) => void;
  onGaiaObserver: (observer: GaiaObserver) => void;
  onGalacticFrame: (on: boolean) => void;
  onStoryStart: () => void;
  onStoryStep: (step: StoryStep) => void;
  onStoryExit: () => void;
  onStoryShare: () => void;
  onSolarPlayingChange: (playing: boolean) => void;
  onSolarPlaybackRateChange: (rate: number) => void;
}

function Context({ view, gaiaObserver = 'sun', galacticFrame = false }: { view: ViewName; gaiaObserver?: GaiaObserver; galacticFrame?: boolean }) {
  const context = VIEW_CONTEXT[view];
  const shifted = view === 'neighbourhood' && gaiaObserver === 'barnard';
  const frame = galacticFrame && view === 'neighbourhood'
    ? shifted ? 'ICRS-aligned axes · geometric only · derived Galactic plane guide · TCB' : 'ICRS-aligned · derived Galactic frame guides · TCB'
    : shifted ? 'ICRS-aligned axes · geometric only · TCB' : context.frame;
  return (
    <div className="scene-context" aria-label="Current observer, scale, and reference frame">
      <span>{shifted ? 'Barnard’s Star / derived observer' : context.position}</span><span>{shifted ? 'Observer-relative model distance · compressed display' : context.scale}</span><span>{frame}</span>
    </div>
  );
}

export default function Expedition({ catalogue, view, planet, gaiaStar, solarEpoch, solarApproach, issEpoch, moonEpoch, gaiaYearOffset, gaiaObserver, galacticFrame, story, storyStep, solarPlaying, solarPlaybackRate, reducedMotion, staticMode, onView, onSelect, onGaiaSelect, onSolarApproach, onSolarEpoch, onIssEpoch, onMoonEpoch, onGaiaYearOffset, onGaiaObserver, onGalacticFrame, onStoryStart, onStoryStep, onStoryExit, onStoryShare, onSolarPlayingChange, onSolarPlaybackRateChange }: ExpeditionProps) {
  const [gaiaMethodOpen, setGaiaMethodOpen] = useState(false);
  const moment = story && storyStep ? storyMoment(story, storyStep) : null;
  const definition = story ? storyDefinition(story) : null;
  useEffect(() => setGaiaMethodOpen(false), [view]);
  if (view === 'earth') {
    return (
      <>
        <section className={`expedition-copy earth-copy${moment ? ' story-active' : ''}`} data-story-step={moment?.step}>
          {moment && <button className="back-button story-exit" onClick={onStoryExit}><ArrowLeft size={16} />Leave the story</button>}
          <span className="section-label">{moment && definition ? `${definition.title} / moment ${moment.step} of ${definition.moments.length}` : 'You are here / Earth'}</span>
          <h1>{moment ? <>{moment.title[0]}<br /><em>{moment.title[1]}</em></> : <>This is<br /><em>home.</em></>}</h1>
          <p>{moment ? moment.body : <>One rocky world around one ordinary star.<br />Every journey outward begins here.</>}</p>
          {moment && story ? <StoryMomentControls story={story} step={moment.step} onStep={onStoryStep} onShare={onStoryShare} onHome={() => onView('earth')} /> : <div className="expedition-actions">
            <button className="primary-button" onClick={() => onView('solar')}>Leave Earth <ArrowRight size={18} /></button>
            {!issEpoch && !moonEpoch && (
              <>
                <button className="text-button you-are-here-open" onClick={onStoryStart}>Begin You Are Here <ArrowUpRight size={15} /></button>
                <button className="text-button iss-open" onClick={() => onIssEpoch(DEFAULT_ISS_EPOCH)}>Meet the ISS <ArrowUpRight size={15} /></button>
                <button className="text-button moon-open" onClick={() => onMoonEpoch(DEFAULT_MOON_EPOCH)}>Meet the Moon <ArrowUpRight size={15} /></button>
              </>
            )}
            <button className="text-button" onClick={() => onView('atlas')}>Explore the exoplanet atlas <ArrowUpRight size={15} /></button>
          </div>}
        </section>
        {issEpoch && <IssExpedition epoch={issEpoch} staticMode={staticMode} onEpoch={onIssEpoch} onClose={() => onIssEpoch(null)} />}
        {moonEpoch && <MoonExpedition epoch={moonEpoch} staticMode={staticMode} onEpoch={onMoonEpoch} onClose={() => onMoonEpoch(null)} />}
        <div className="earth-credit">NASA Blue Marble · composite imagery, not a live cloud view</div>
        <Context view={view} />
      </>
    );
  }

  if (view === 'solar') {
    const bodies = solarDisplayBodies(solarEpoch);
    return (
      <>
        <section className={`expedition-copy solar-copy${moment ? ' story-active' : ''}`} data-story-step={moment?.step}>
          <button className={`back-button${moment ? ' story-exit' : ''}`} onClick={() => moment ? onStoryExit() : onView('earth')}><ArrowLeft size={16} />{moment ? 'Leave the story' : 'Back to Earth'}</button>
          <span className="section-label">{moment && definition ? `${definition.title} / moment ${moment.step} of ${definition.moments.length}` : 'Our Solar System / selected epoch'}</span>
          <h1>{moment ? <>{moment.title[0]}<br /><em>{moment.title[1]}</em></> : <>A family<br />of <em>worlds.</em></>}</h1>
          <p>{moment ? moment.body : <>Eight planets at your chosen instant.<br />{staticMode ? 'Still view · choose an instant below.' : 'Drag to change your viewpoint.'}</>}</p>
          {moment && story ? <StoryMomentControls story={story} step={moment.step} onStep={onStoryStep} onShare={onStoryShare} onHome={() => onView('earth')} /> : <div className="expedition-actions">
            <button className="primary-button" aria-label="Travel to nearby suns" onClick={() => onView('neighbourhood')}><span className="solar-course-full">Travel to nearby suns</span><span className="solar-course-compact">Nearby suns</span><ArrowRight size={18} /></button>
          </div>}
        </section>
        <SolarTimeControls epoch={solarEpoch} playing={solarPlaying} rate={solarPlaybackRate} reducedMotion={reducedMotion} staticMode={staticMode} onEpoch={onSolarEpoch} onPlayingChange={onSolarPlayingChange} onRateChange={onSolarPlaybackRateChange} />
        <ol className="solar-worlds" aria-label="Planets in the selected-epoch Solar System model; activate one to approach">
          {bodies.map((body) => <li
            key={body.name}
            className={`${body.name === 'Earth' ? 'is-earth' : ''}${solarApproach === body.name ? ' is-approached' : ''}`}
            tabIndex={0}
            role="button"
            aria-pressed={solarApproach === body.name}
            data-solar-body={body.name}
            aria-label={`${body.name}. ${body.name === 'Earth' ? 'You are here. ' : ''}${body.heliocentricAu.toFixed(3)} au from the Sun. Derived selected-epoch model. Activate to approach.`}
            onClick={() => onSolarApproach(body.name)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSolarApproach(body.name);
              }
            }}
          ><i style={{ background: body.color }} />{body.name}{body.name === 'Earth' && <span>You are here</span>}</li>)}
        </ol>
        {solarApproach && <button className="scene-return" onClick={() => onSolarApproach(null)}><ArrowLeft size={15} />Return to whole Solar System<span className="sr-only"> from {solarApproach}</span></button>}
        <div className="expedition-disclosure">Derived geometric heliocentric EQJ/J2000 au → ECL/J2000 display · no light-time or aberration correction · rings are guides · approach preserves this model</div>
        <Context view={view} />
      </>
    );
  }

  if (view === 'neighbourhood') {
    const hosts = nearbyHosts(catalogue);
    const destination = catalogue.byName.get(GOLDEN_PLANET);
    const shifted = gaiaObserver === 'barnard';
    const stars = gaiaVisibleStars(gaiaObserver);
    const selectedGaiaState = gaiaStar ? gaiaObserverViewAt(gaiaStar, gaiaYearOffset, gaiaObserver) : null;
    const selectedGaiaGalactic = galacticFrame && selectedGaiaState ? icrsToGalactic(selectedGaiaState.ra, selectedGaiaState.dec) : null;
    return (
      <>
        <section className={`expedition-copy neighbourhood-copy${shifted ? ' gaia-observer-active' : ''}${gaiaStar ? ' gaia-inspection-active' : ''}${moment ? ' story-active' : ''}`} data-story-step={moment?.step}>
          <button className="back-button story-exit" onClick={() => moment ? onStoryExit() : onView('solar')}><ArrowLeft size={16} />{moment ? 'Leave the story' : 'Back to the Solar System'}</button>
          <span className="section-label">{moment && definition ? `${definition.title} / moment ${moment.step} of ${definition.moments.length} · ${formatGaiaTime(gaiaYearOffset)}` : `${shifted ? 'Barnard’s Star observer' : 'Gaia DR3 neighbourhood'} / ${gaiaYearOffset === 0 ? 'J2016.0' : formatGaiaTime(gaiaYearOffset)}`}</span>
          <h1>{moment ? <>{moment.title[0]}<br /><em>{moment.title[1]}</em></> : shifted ? <>Same stars.<br /><em>New perspective.</em></> : <>Other suns.<br /><em>Real directions.</em></>}</h1>
          <p>{moment ? moment.body : shifted ? <>{stars.length} sources. Six real stars: an illustrative thread. NASA hosts are hidden; the Sun is home.</> : <>{stars.length} nearby stars with high-confidence Gaia astrometry. Larger lights mark {hosts.length} exoplanet hosts from the preserved NASA snapshot.</>}</p>
          {moment && story ? <StoryMomentControls story={story} step={moment.step} onStep={onStoryStep} onShare={onStoryShare} onHome={() => onView('earth')} /> : <div className="expedition-actions">
            {destination && <button className="primary-button" aria-label="Plot course for TRAPPIST-1" onClick={() => onSelect(destination)}><span className="neighbourhood-label-full">Plot course for TRAPPIST-1</span><span className="neighbourhood-label-compact">Visit TRAPPIST-1</span><ArrowRight size={18} /></button>}
            <button className="text-button" aria-label="Open the full exoplanet atlas" onClick={() => onView('atlas')}><span className="neighbourhood-label-full">Open the full exoplanet atlas</span><span className="neighbourhood-label-compact">Atlas</span><ArrowUpRight size={15} /></button>
          </div>}
          <details className="gaia-method" onToggle={(event) => setGaiaMethodOpen(event.currentTarget.open)}>
            <summary>Catalogue &amp; distance method</summary>
            <div>
              <button className="icon-button gaia-method-close" onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')} aria-label="Close catalogue and distance method"><X size={14} /></button>
              {gaiaMethodOpen && <><GaiaSurveyContext /><MilkyWayContext /></>}
              <p>Largest-parallax sources inside a 20 pc gate, with G ≤ 12, parallax S/N ≥ 20, RUWE ≤ 1.4, at least 10 visibility periods, and five-parameter solutions. This is not a complete census. A display-space octree culls offscreen sources; small or distant nodes use smaller, dimmer sprites. Every rendered point remains one exact retained source—no synthetic aggregate stars or binary pages. The selector retains the full bounded set.</p>
              <p>Measured ICRS-aligned directions and proper motions begin at J2016.0 (TCB). Gaia pmra is μα* = μα cos δ. Selected times use constant Cartesian transverse velocity with the Bailer–Jones median distance. Radial velocity is zero only as an explicit model assumption; full covariance is not propagated.</p>
              <p>The optional Galactic frame overlay applies the IAU rotation in its Hipparcos-catalogue formulation—exact canonical angles: north Galactic pole ICRS α 192.85948°, δ +27.12825°, ascending-node Galactic longitude 32.93192°—to derive Galactic longitude l and latitude b from the displayed directions. The b = 0 equator circle and the Sun-defined centre direction are definitional geometry, not observed structures. The centre-distance context 8,178 ± 13 (stat) ± 22 (sys) pc is the GRAVITY Collaboration 2019 geometric measurement, never a display-space distance. From Barnard’s Star the Sun-defined centre marker is hidden; the b = 0 direction circle is observer-invariant and remains. <a href={GALACTIC_FRAME.source.rotationDocumentation} target="_blank" rel="noreferrer">IAU SOFA frame documentation</a> · <a href="https://arxiv.org/abs/1904.05721" target="_blank" rel="noreferrer">GRAVITY 2019 distance</a></p>
              {shifted ? <><p>Barnard’s selected-time derived Cartesian vector is subtracted from every other retained source. Observer-relative direction and model distance are derived; published medians and intervals remain J2016.0 heliocentric values. Display radius uses model-relative distance without a new interval. This is geometric only: no light-time, aberration, visibility, or observer-surface correction.</p><p>The lines are ours. The stars are real. The six-source thread is an application-only visual guide, not an IAU constellation or a physical association. The observer itself has no sky direction and is omitted. Independent NASA hosts are hidden, not propagated or crossmatched.</p></> : <><p>Published geometric posterior medians and 16th–84th percentile intervals remain J2016.0 distances—not direct parallax inversion or selected-time intervals. Each star’s logarithmic display radius stays fixed at its reference median while its direction moves. The independent NASA hosts remain at archive directions and are not a Gaia crossmatch.</p><p>The faint six-source thread is an application-only visual guide, not an IAU constellation or physical association. Its source identities and positions are measured or derived; only the connecting lines are illustrative.</p></>}
              <label>Inspect by Gaia source ID
                <select value={gaiaStar?.source_id ?? ''} onChange={(event) => {
                  onGaiaSelect(GAIA_BY_ID.get(event.target.value) ?? null);
                  event.currentTarget.closest('details')?.removeAttribute('open');
                }}>
                  <option value="">Choose one of {stars.length} sources</option>
                  {stars.map((star) => <option key={star.source_id} value={star.source_id}>{star.source_id} · {star.r_med_geo.toFixed(2)} pc</option>)}
                </select>
              </label>
              {!shifted && <label>Visit a NASA host
                <select value="" onChange={(event) => {
                  const host = hosts.find((candidate) => candidate.planet.hostname === event.target.value);
                  if (host) onSelect(host.planet);
                }}>
                  <option value="" disabled>Choose one of {hosts.length} independent host lights</option>
                  {hosts.map((host) => <option key={host.planet.hostname} value={host.planet.hostname}>{host.planet.hostname} · {host.distancePc.toFixed(2)} pc</option>)}
                </select>
              </label>}
              <nav aria-label="Gaia scientific sources"><a href={GAIA_NEIGHBOURHOOD.source.catalogueDocumentation} target="_blank" rel="noreferrer">Gaia DR3 documentation <ArrowUpRight size={12} /></a><a href={GAIA_NEIGHBOURHOOD.source.astrometryDocumentation} target="_blank" rel="noreferrer">Astrometry field definitions <ArrowUpRight size={12} /></a><a href={GAIA_NEIGHBOURHOOD.source.distanceReference} target="_blank" rel="noreferrer">Distance method <ArrowUpRight size={12} /></a><a href="https://www.iau.org/IAU/IAU/Astronomy-FAQs/Constellations.aspx" target="_blank" rel="noreferrer">IAU constellation perspective <ArrowUpRight size={12} /></a></nav>
            </div>
          </details>
        </section>
        <GaiaTimeControls offset={gaiaYearOffset} observer={gaiaObserver} galacticFrame={galacticFrame} staticMode={staticMode} suppressed={gaiaMethodOpen || gaiaStar !== null} onOffset={onGaiaYearOffset} onObserver={onGaiaObserver} onGalacticFrame={onGalacticFrame} />
        {gaiaStar && selectedGaiaState && (
          <aside className="gaia-inspector" aria-label="Selected Gaia source" aria-live="polite">
            <button className="icon-button" onClick={() => onGaiaSelect(null)} aria-label="Close Gaia source inspector"><X size={15} /></button>
            <span className="section-label">MEASURED ASTROMETRY · DERIVED {shifted ? 'OBSERVER GEOMETRY' : 'DISTANCE'}</span>
            <strong>Gaia DR3 {gaiaStar.source_id}</strong>
            <dl>
              <div><dt>J2016.0 distance</dt><dd>{gaiaStar.r_med_geo.toFixed(4)} pc <small>{gaiaStar.r_lo_geo.toFixed(4)}–{gaiaStar.r_hi_geo.toFixed(4)} · 16th–84th percentile · heliocentric</small></dd></div>
              <div><dt>{shifted ? 'Barnard-centred RA / Dec' : 'Selected-time RA / Dec'}</dt><dd>{selectedGaiaState.ra.toFixed(6)}° / {selectedGaiaState.dec.toFixed(6)}° <small>Derived · ICRS-aligned{shifted ? ' axes · geometric only' : ''} · TCB</small></dd></div>
              {selectedGaiaGalactic && <div><dt>Galactic l / b</dt><dd>{selectedGaiaGalactic.l.toFixed(6)}° / {selectedGaiaGalactic.b.toFixed(6)}° <small>Derived from the displayed {shifted ? 'Barnard-centred' : 'selected-time'} direction · IAU frame · definitional, not observed</small></dd></div>}
              {shifted && <div><dt>Model-relative distance</dt><dd>{selectedGaiaState.observerDistancePc.toFixed(4)} pc <small>Derived · no observer-relative interval</small></dd></div>}
              <div><dt>Proper motion μα* / μδ</dt><dd>{gaiaStar.pmra.toFixed(3)} ± {gaiaStar.pmra_error.toFixed(3)} / {gaiaStar.pmdec.toFixed(3)} ± {gaiaStar.pmdec_error.toFixed(3)} <small>mas / Julian year · measured</small></dd></div>
              <div><dt>Parallax</dt><dd>{gaiaStar.parallax.toFixed(3)} ± {gaiaStar.parallax_error.toFixed(3)} mas</dd></div>
              <div><dt>Gaia G / BP−RP</dt><dd>{gaiaStar.phot_g_mean_mag.toFixed(2)} / {gaiaStar.bp_rp.toFixed(2)} mag</dd></div>
              <div><dt>RUWE / visibility</dt><dd>{gaiaStar.ruwe.toFixed(2)} / {gaiaStar.visibility_periods_used} periods</dd></div>
            </dl>
            <span className="gaia-inspector-limit">{shifted ? 'Observer-relative direction and distance are derived by vector subtraction. Radial velocity is zero by assumption; no full-covariance propagation, observer-relative distance interval, light-time, aberration, visibility, or observer-surface correction is claimed. Published distances remain J2016.0 heliocentric values.' : 'Selected-time direction is derived. Radial velocity is zero by assumption; no full-covariance propagation or selected-time distance interval is claimed. Display radius remains fixed at the reference median.'}</span>
            <span>{formatGaiaTime(gaiaYearOffset)} · {shifted ? 'Barnard-centred · ICRS-aligned axes' : 'ICRS-aligned'}</span>
          </aside>
        )}
        <div className="expedition-disclosure">{shifted ? 'Derived Barnard-centred model · illustrative six-star thread · NASA hosts hidden · no light-time or aberration correction' : 'Gaia DR3 measured J2016.0 astrometry · derived selected-time directions · fixed reference-distance display · illustrative six-star thread · not a complete census'}{galacticFrame ? ' · derived Galactic frame guides' : ''}</div>
        <Context view={view} gaiaObserver={gaiaObserver} galacticFrame={galacticFrame} />
      </>
    );
  }

  if (view === 'lookback' && planet) {
    const geometry = lookBackGeometry(planet);
    if (!geometry) return null;
    return (
      <>
        <section className={`expedition-copy lookback-copy${moment ? ' story-active' : ''}`} data-story-step={moment?.step}>
          <button className={`back-button${moment ? ' story-exit' : ''}`} onClick={() => moment ? onStoryExit() : onView('planet')}><ArrowLeft size={16} />{moment ? 'Leave the story' : `Resume ${planet.pl_name}`}</button>
          <span className="section-label">{moment && definition ? `${definition.title} / moment ${moment.step} of ${definition.moments.length} · ${planet.hostname}` : `Looking back / ${planet.hostname}`}</span>
          <h1>{moment ? <>{moment.title[0]}<br /><em>{moment.title[1]}</em></> : <>Home is<br /><em>a direction.</em></>}</h1>
          <p>{moment ? <>{moment.body}<br />Published Earth–system distance: {geometry.distancePc.toFixed(2)} pc.</> : <>From {planet.hostname}, the Sun lies {geometry.distancePc.toFixed(2)} pc away in the catalogue’s geometry. Earth is far too small to resolve.</>}</p>
          {moment && story ? <StoryMomentControls story={story} step={moment.step} onStep={onStoryStep} onShare={onStoryShare} onHome={() => onView('earth')} /> : <div className="expedition-actions">
            <button className="primary-button" onClick={() => onView('earth')}><Home size={17} />Return to Earth</button>
            <button className="text-button" onClick={() => onView('planet')}>Resume the portrait <ArrowRight size={15} /></button>
          </div>}
        </section>
        <div className="home-marker" aria-hidden="true"><span />Sun and Earth<span>unresolved at this scale</span></div>
        <div className="expedition-disclosure">Schematic look-back · archive direction · distance compressed · not an observed view</div>
        <Context view={view} />
      </>
    );
  }

  return null;
}
