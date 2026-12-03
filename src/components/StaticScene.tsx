import type { Catalogue, PlanetRow, ViewName } from '../types';
import { generateWorld, displayOrbit, systemArchitecture } from '../lib/world';
import { hashString, skyPosition } from '../lib/catalogue';
import { hostColor, lookBackGeometry, nearbyHosts, solarDisplayBodies } from '../lib/goldenPath';
import { BARNARD_SOURCE_ID, formatGaiaTime, gaiaDisplayColour, gaiaObserverViewAt, gaiaReferencePatternAt, gaiaSunViewAt, gaiaVisibleStars, type GaiaObserver, type GaiaStar } from '../lib/gaia';
import { GALACTIC_CENTRE_DISPLAY, GALACTIC_CENTRE_ICRS, GALACTIC_FRAME, GALACTIC_GUIDE_RADIUS, GALACTIC_PLANE_SEGMENTS, galacticPlaneDisplayCircle } from '../lib/galactic';
import { formatSolarEpoch } from '../lib/solarTime';
import { formatIssEpoch, issStateAt, issTraceAt } from '../lib/iss';
import { formatMoonEpoch, moonStateAt, moonTraceAt } from '../lib/moon';
import { systemHomeGeometry } from '../lib/wayfinding';

interface StaticSceneProps {
  catalogue: Catalogue;
  view: ViewName;
  planet: PlanetRow | null;
  solarEpoch: string;
  solarApproach: string | null;
  issEpoch: string | null;
  moonEpoch: string | null;
  gaiaYearOffset: number;
  gaiaObserver: GaiaObserver;
  galacticFrame: boolean;
  onSelect: (planet: PlanetRow) => void;
  onGaiaSelect: (star: GaiaStar) => void;
}

export default function StaticScene({ catalogue, view, planet, solarEpoch, solarApproach, issEpoch, moonEpoch, gaiaYearOffset, gaiaObserver, galacticFrame, onSelect, onGaiaSelect }: StaticSceneProps) {
  const iss = view === 'earth' && issEpoch ? { state: issStateAt(issEpoch), trace: issTraceAt(issEpoch) } : null;
  const moon = view === 'earth' && moonEpoch ? { state: moonStateAt(moonEpoch), trace: moonTraceAt(moonEpoch) } : null;
  if (view === 'earth') {
    return (
      <div className="static-scene static-earth-scene" data-testid="static-scene">
        <div className="static-earth-orbit">
          <div
            className="static-earth"
            style={{ backgroundImage: `url(${import.meta.env.BASE_URL}textures/earth-blue-marble.jpg)` }}
            role="img"
            aria-label="Still NASA Blue Marble composite of Earth; not a live cloud view"
          />
          {iss && (
            <svg className="static-iss" viewBox="-3.3 -3.3 6.6 6.6" role="img" aria-label={`Still SGP4-derived ISS position at ${formatIssEpoch(issEpoch!)}; TEME direction with radial separation exaggerated`} data-testid="static-iss">
              <polyline points={iss.trace.map((point) => `${point.x},${-point.y}`).join(' ')} fill="none" stroke="#c3b18e" strokeOpacity="0.4" strokeWidth="0.025" />
              <g data-iss-marker data-teme-km={iss.state.temeKm.join(',')}>
                <circle cx={iss.state.displayPosition.x} cy={-iss.state.displayPosition.y} r="0.13" fill="#f4d7a1" />
                <circle cx={iss.state.displayPosition.x} cy={-iss.state.displayPosition.y} r="0.24" fill="none" stroke="#dac39e" strokeWidth="0.025" />
                <title>ISS (ZARYA): derived TEME position, not live telemetry</title>
              </g>
            </svg>
          )}
          {moon && (
            <svg className="static-moon" viewBox="-4.2 -4.2 8.4 8.4" role="img" aria-label={`Still GeoMoon-derived Moon direction at ${formatMoonEpoch(moonEpoch!)}; ECL/J2000 direction with radial separation compressed`} data-testid="static-moon">
              <polyline points={moon.trace.map((point) => `${point.x},${-point.y}`).join(' ')} fill="none" stroke="#b9b8ae" strokeOpacity="0.38" strokeWidth="0.025" />
              <g data-moon-marker data-eqj-au={moon.state.eqjAu.join(',')} data-ecl-au={moon.state.eclipticAu.join(',')}>
                <circle cx={moon.state.displayPosition.x} cy={-moon.state.displayPosition.y} r="0.24" fill="#d9d4c7" />
                <circle cx={moon.state.displayPosition.x} cy={-moon.state.displayPosition.y} r="0.36" fill="none" stroke="#c7c4b8" strokeWidth="0.025" />
                <title>Moon: derived geocentric direction; schematic marker, not an observed surface or phase</title>
              </g>
            </svg>
          )}
        </div>
      </div>
    );
  }

  if (view === 'solar') {
    const bodies = solarDisplayBodies(solarEpoch);
    const approached = solarApproach ? bodies.find((body) => body.name === solarApproach) : undefined;
    if (approached) {
      return (
        <div className="static-scene static-solar static-solar-approach" data-testid="static-scene" data-solar-approach={approached.name} data-eqj-au={approached.eqjAu.join(',')} data-ecl-au={approached.eclipticAu.join(',')}>
          <div className="static-solar-close-orbit" aria-hidden="true" />
          <span className="static-solar-close-body" style={{ background: approached.color, boxShadow: `0 0 70px ${approached.color}44` }} role="img" aria-label={`Still close-study marker for ${approached.name}; ${approached.heliocentricAu.toFixed(3)} au from the Sun at ${formatSolarEpoch(solarEpoch)}; enlarged schematic body, not an observed surface`} />
          <span className="static-solar-close-caption">{approached.name} / selected-epoch still<br />{approached.heliocentricAu.toFixed(3)} au heliocentric · enlarged schematic marker</span>
        </div>
      );
    }
    return (
      <div className="static-scene static-solar" data-testid="static-scene">
        <svg viewBox="-32 -32 64 64" role="img" aria-label={`Still heliocentric model of eight planets at ${formatSolarEpoch(solarEpoch)}; distances compressed and bodies enlarged`}>
          <circle cx="0" cy="0" r="1.1" fill="#e7c28d" />
          {bodies.map((body) => (
            <g key={body.name} data-solar-body={body.name} data-eqj-au={body.eqjAu.join(',')} data-ecl-au={body.eclipticAu.join(',')}>
              <circle cx="0" cy="0" r={body.displayRadius} fill="none" stroke="#789087" strokeOpacity="0.12" strokeWidth="0.06" />
              <circle cx={body.position.x} cy={body.position.z} r={body.radius} fill={body.color}>
                <title>{body.name}: modelled heliocentric position at {formatSolarEpoch(solarEpoch)}</title>
              </circle>
              {body.name === 'Earth' && <circle cx={body.position.x} cy={body.position.z} r="0.65" fill="none" stroke="#dac39e" strokeWidth="0.08" />}
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (view === 'neighbourhood') {
    const shifted = gaiaObserver === 'barnard';
    const stars = gaiaVisibleStars(gaiaObserver);
    const views = stars.map((star) => ({ star, state: gaiaObserverViewAt(star, gaiaYearOffset, gaiaObserver) }));
    const pattern = gaiaReferencePatternAt(gaiaYearOffset, gaiaObserver);
    const home = gaiaSunViewAt(gaiaYearOffset, gaiaObserver);
    const homePosition = home?.displayPosition ?? { x: 0, y: 0, z: 0 };
    const galacticCircle = galacticFrame ? galacticPlaneDisplayCircle() : null;
    return (
      <div className="static-scene static-neighbourhood" data-testid="static-scene">
        <svg viewBox="-32 -32 64 64" role="img" data-gaia-observer={gaiaObserver} data-gaia-visible-count={stars.length} data-galactic-frame={galacticFrame ? 'on' : undefined} aria-label={`${shifted ? `Still geometric map from Barnard’s Star of 383 retained Gaia DR3 sources at ${formatGaiaTime(gaiaYearOffset)}; observer self-direction omitted; illustrative six-source thread; NASA hosts hidden; no light-time or aberration correction` : `Still map of 384 quality-filtered Gaia DR3 stars at ${formatGaiaTime(gaiaYearOffset)} and 96 independent NASA exoplanet hosts at preserved archive directions; illustrative six-source thread, not an official constellation; fixed reference-distance display; not a complete census`}${galacticFrame ? '; derived Galactic frame guides shown: definitional b = 0 equator direction circle, not an observed structure' : ''}`}>
          <polygon className="gaia-reference-thread" points={pattern.map((view) => `${view.displayPosition.x},${view.displayPosition.z}`).join(' ')} fill="none" stroke="#c3b18e" strokeOpacity="0.3" strokeWidth="0.09" pointerEvents="none" data-source-ids={pattern.map((view) => view.sourceId).join(',')} data-thread-display={pattern.map((view) => [view.displayPosition.x, view.displayPosition.y, view.displayPosition.z].join(',')).join('|')} />
          {galacticCircle && (
            <g className="galactic-frame-guides" pointerEvents="none">
              <polygon className="galactic-plane-guide" points={galacticCircle.map((point) => `${point.x},${point.z}`).join(' ')} fill="none" stroke="#9db8d9" strokeOpacity="0.35" strokeWidth="0.07" data-galactic-plane="b0" data-radius={GALACTIC_GUIDE_RADIUS} data-segments={GALACTIC_PLANE_SEGMENTS} data-plane-display={galacticCircle.map((point) => [point.x, point.y, point.z].join(',')).join('|')}>
                <title>Derived IAU Galactic equator direction circle (b = 0) · observer-invariant definitional geometry, not an observed structure · display radius {GALACTIC_GUIDE_RADIUS.toFixed(3)} is a display convenience</title>
              </polygon>
              {!shifted && (
                <g className="galactic-centre-guide" data-ra-deg={GALACTIC_CENTRE_ICRS.ra} data-dec-deg={GALACTIC_CENTRE_ICRS.dec} data-display-position={[GALACTIC_CENTRE_DISPLAY.x, GALACTIC_CENTRE_DISPLAY.y, GALACTIC_CENTRE_DISPLAY.z].join(',')}>
                  <circle cx={GALACTIC_CENTRE_DISPLAY.x} cy={GALACTIC_CENTRE_DISPLAY.z} r="0.3" fill="#9db8d9" fillOpacity="0.85" />
                  <circle cx={GALACTIC_CENTRE_DISPLAY.x} cy={GALACTIC_CENTRE_DISPLAY.z} r="0.55" fill="none" stroke="#9db8d9" strokeOpacity="0.5" strokeWidth="0.05" />
                  <title>Galactic centre direction · Sun-defined l = 0, b = 0 · derived definitional geometry, not an observed structure · distance context {GALACTIC_FRAME.centre.distancePc.toLocaleString('en-US')} ± {GALACTIC_FRAME.centre.distanceStatErrorPc} (stat) ± {GALACTIC_FRAME.centre.distanceSysErrorPc} (sys) pc (GRAVITY 2019), never a display-space distance</title>
                </g>
              )}
            </g>
          )}
          {views.map(({ star, state }) => {
            const position = state.displayPosition;
            return (
              <circle
                className="gaia-star"
                key={star.source_id}
                cx={position.x}
                cy={position.z}
                r="0.13"
                fill={gaiaDisplayColour(star.bp_rp)}
                opacity="0.8"
                onClick={() => onGaiaSelect(star)}
                data-gaia-source={star.source_id}
                data-ra-deg={state.ra}
                data-dec-deg={state.dec}
                data-display-position={[position.x, position.y, position.z].join(',')}
                data-relative-position-pc={[state.relativePositionPc.x, state.relativePositionPc.y, state.relativePositionPc.z].join(',')}
                data-observer-distance-pc={state.observerDistancePc}
              >
                <title>Gaia DR3 {star.source_id}: derived {shifted ? 'Barnard-centred' : 'selected-time'} direction at {formatGaiaTime(gaiaYearOffset)}; {star.r_med_geo.toFixed(3)} pc is the published J2016.0 heliocentric geometric posterior median{shifted ? `; ${state.observerDistancePc.toFixed(4)} pc is derived model-relative distance without an interval` : ''}</title>
              </circle>
            );
          })}
          {!shifted && nearbyHosts(catalogue).map((host) => (
            <circle className="nasa-exoplanet-host" key={host.planet.hostname} cx={host.position.x} cy={host.position.z} r="0.25" fill={hostColor(host)} stroke="#f1dec0" strokeWidth="0.05" opacity="0.9" onClick={() => onSelect(host.planet)}>
              <title>{host.planet.hostname}: {host.distancePc.toFixed(2)} parsecs, NASA archive-reported; direction unchanged by Gaia selected time</title>
            </circle>
          ))}
          <circle className="gaia-home" cx={homePosition.x} cy={homePosition.z} r="0.5" fill="#e5c49a" data-display-position={[homePosition.x, homePosition.y, homePosition.z].join(',')} data-relative-position-pc={home ? [home.relativePositionPc.x, home.relativePositionPc.y, home.relativePositionPc.z].join(',') : '0,0,0'} data-observer-distance-pc={home?.observerDistancePc ?? 0}><title>Sun / home{shifted ? ' · derived opposite the observer vector' : ''}</title></circle>
          {shifted && <circle className="gaia-observer" cx="0" cy="0" r="0.36" fill="#dc7957" data-gaia-source={BARNARD_SOURCE_ID} data-display-position="0,0,0"><title>Barnard’s Star / observer origin · no sky direction from itself</title></circle>}
        </svg>
      </div>
    );
  }

  if (view === 'lookback' && planet) {
    const geometry = lookBackGeometry(planet);
    return (
      <div className="static-scene static-lookback" data-testid="static-scene">
        <div className="static-home-path" aria-hidden="true" />
        <div className="static-home-sun" role="img" aria-label={geometry ? `Schematic direction from ${planet.hostname} towards the Sun and unresolved Earth, ${geometry.distancePc.toFixed(2)} parsecs` : 'Home direction unavailable'} />
      </div>
    );
  }

  if (view === 'planet' && planet) {
    const world = generateWorld(planet);
    return (
      <div className="static-scene static-planet" data-testid="static-scene">
        <div
          className={`static-globe static-${world.surface}`}
          style={{
            '--world-a': world.palette[0],
            '--world-b': world.palette[1],
            '--world-c': world.palette[2],
            '--world-light': world.starColor,
            '--world-turn': `${(world.seed % 40) - 20}deg`,
          } as React.CSSProperties}
          role="img"
          aria-label={`Still artistic reconstruction of ${planet.pl_name}`}
        />
      </div>
    );
  }

  if (view === 'system' && planet) {
    const siblings = catalogue.systems.get(planet.hostname) ?? [planet];
    const architecture = systemArchitecture(planet);
    const circumbinary = architecture.kind === 'circumbinary';
    const home = systemHomeGeometry(planet);
    const projectedHomeLength = home.status === 'ready' ? Math.hypot(home.direction.x, home.direction.z) : 0;
    const homePoint = home.status === 'ready' && projectedHomeLength > 1e-9
      ? { x: home.direction.x / projectedHomeLength * 24, y: home.direction.z / projectedHomeLength * 24 }
      : null;
    return (
      <div
        className="static-scene static-system"
        data-testid="static-scene"
        data-system-architecture={architecture.kind}
        data-system-star-count={architecture.starCount ?? undefined}
        data-companion-geometry={circumbinary ? 'IMAGINED' : 'NONE'}
        data-system-home-status={home.status}
        data-system-home-direction={home.status === 'ready' ? [home.direction.x, home.direction.y, home.direction.z].join(',') : undefined}
        data-system-home-distance-pc={home.status === 'ready' ? home.distancePc : undefined}
      >
        {homePoint && (
          <svg className="static-system-home-direction" viewBox="-32 -32 64 64" aria-hidden="true" data-system-home-marker data-display-position={[homePoint.x, homePoint.y].join(',')}>
            <line x1="0" y1="0" x2={homePoint.x} y2={homePoint.y} stroke="#c3b18e" strokeOpacity="0.25" strokeWidth="0.08" strokeDasharray="0.5 0.7" />
            <circle cx={homePoint.x} cy={homePoint.y} r="0.75" fill="#e5c49a" />
            <circle cx={homePoint.x} cy={homePoint.y} r="1.5" fill="none" stroke="#dac39e" strokeOpacity="0.55" strokeWidth="0.08" />
          </svg>
        )}
        <p className="static-system-home-note" role="note" data-system-home-note><strong>{home.label}</strong><span>{home.detail}</span></p>
        {circumbinary && <span className="static-binary-link" aria-hidden="true" />}
        <div className="static-star" style={{ background: generateWorld(planet).starColor }} />
        {circumbinary && <span className="static-companion-marker" role="img" aria-label="Illustrative companion-star marker; position, separation, and size are not measured" />}
        {siblings.map((item, index) => {
          const orbit = displayOrbit(item, index);
          const angle = (hashString(item.pl_name) % 360) * Math.PI / 180;
          const scale = 13 + orbit.radius * 7;
          const world = generateWorld(item);
          return (
            <div key={item.pl_name}>
              <span className={`static-orbit${item.pl_name === planet.pl_name ? ' is-selected' : ''}`} style={{ width: scale * 2, height: scale * 1.15 }} />
              <button
                className="static-system-planet"
                style={{ left: `calc(50% + ${Math.cos(angle) * scale}px)`, top: `calc(50% + ${Math.sin(angle) * scale * 0.55}px)`, background: world.palette[1] }}
                onClick={() => onSelect(item)}
                aria-label={`Select ${item.pl_name}`}
              />
            </div>
          );
        })}
      </div>
    );
  }

  if (view === 'atlas') {
    const systems = [...catalogue.systems.values()].slice(0, 900);
    return (
      <div className="static-scene static-atlas" data-testid="static-scene">
        <svg viewBox="-40 -40 80 80" role="img" aria-label="Still map of observed planetary systems; use search to select a world">
          {systems.map((siblings) => {
            const item = siblings[0];
            const point = skyPosition(item);
            return <circle key={item.hostname} cx={point.x} cy={-point.y} r="0.11" fill={generateWorld(item).starColor} opacity="0.7" />;
          })}
          <circle cx="0" cy="0" r="0.45" fill="#d7b58a" />
        </svg>
      </div>
    );
  }

  return null;
}
