import { useMemo, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { Catalogue } from '../types';
import { archiveHammerPoint, buildDiscoveryFootprints, DISCOVERY_FOOTPRINTS, selectDiscoveryFootprints, type DiscoverySelection } from '../lib/discoveryFootprints';
import { useDialogFocus } from '../lib/useDialogFocus';

interface DiscoveryFootprintsProps {
  catalogue: Catalogue;
  onClose: () => void;
}

function pathFor(points: Array<{ x: number; y: number }>): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
}

const MERIDIANS = [0, 60, 120, 180, 240, 300].map((ra) => pathFor(Array.from({ length: 61 }, (_, index) => archiveHammerPoint(ra, -90 + index * 3))));
const PARALLELS = [-60, -30, 0, 30, 60].map((dec) => pathFor(Array.from({ length: 121 }, (_, index) => {
  // Trace λ = −180° through just below +180° without joining the two seam edges.
  const longitude = -180 + index * 3;
  return archiveHammerPoint((longitude + 360) % 360, dec);
})));

export default function DiscoveryFootprints({ catalogue, onClose }: DiscoveryFootprintsProps) {
  const [selection, setSelection] = useState<DiscoverySelection>('all');
  const dialogRef = useDialogFocus<HTMLElement>(onClose);
  const allPoints = useMemo(() => buildDiscoveryFootprints(catalogue.planets), [catalogue]);
  const points = useMemo(() => selectDiscoveryFootprints(allPoints, selection), [allPoints, selection]);
  const selectedFacility = DISCOVERY_FOOTPRINTS.facilities.find((facility) => facility.id === selection);
  const { source, projection } = DISCOVERY_FOOTPRINTS;

  return (
    <div className="discovery-layer">
      <button className="discovery-backdrop" onClick={onClose} aria-label="Close discovery footprints" />
      <section ref={dialogRef} className="discovery-panel" role="dialog" aria-modal="true" aria-labelledby="discovery-title" aria-describedby="discovery-intro" data-status="DERIVED">
        <header className="discovery-header">
          <div>
            <span className="section-label">Atlas field note / 26 Nov 2026 preserved snapshot</span>
            <h2 id="discovery-title">Discovery has <em>a geography.</em></h2>
            <p id="discovery-intro">Where we found worlds reflects how we searched. Explore the pattern without leaving the Atlas.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close discovery footprints"><X size={20} /></button>
        </header>

        <div className="discovery-content">
          <div className="discovery-visual">
            <div className="discovery-filters" role="group" aria-label="Filter discovery map by exact facility">
              <button className={selection === 'all' ? 'active' : ''} aria-pressed={selection === 'all'} onClick={() => setSelection('all')}>All discoveries <small aria-hidden="true">{allPoints.length.toLocaleString('en-US')}</small></button>
              {DISCOVERY_FOOTPRINTS.facilities.map((facility) => (
                <button key={facility.id} className={selection === facility.id ? 'active' : ''} aria-pressed={selection === facility.id} onClick={() => setSelection(facility.id)}>{facility.label} <small aria-hidden="true">{facility.rowCount.toLocaleString('en-US')}</small></button>
              ))}
            </div>

            <figure className="discovery-figure" data-selection={selection} data-row-count={points.length}>
              <div className="discovery-map">
                <svg viewBox="0 0 1200 600" role="img" aria-labelledby="discovery-map-title discovery-map-description" data-projection="Hammer" data-coordinate-epoch="UNSPECIFIED" data-coordinate-frame="UNSPECIFIED">
                  <title id="discovery-map-title">{selectedFacility ? `${selectedFacility.label} discovery footprint` : 'All preserved exoplanet discoveries'}: {points.length.toLocaleString('en-US')} planet rows</title>
                  <desc id="discovery-map-description">One point per NASA archive planet row at its planetary system’s reported right ascension and declination. Hammer projection; right ascension zero is centred and increases left, north is up. Epoch and frame are unspecified. Siblings overlap. No distance, sensitivity, completeness, or detector-boundary encoding.</desc>
                  <ellipse className="discovery-map-boundary" cx="600" cy="300" rx="600" ry="300" />
                  <g className="discovery-graticule" aria-hidden="true">
                    {MERIDIANS.map((path, index) => <path key={`meridian-${index}`} d={path} />)}
                    {PARALLELS.map((path, index) => <path key={`parallel-${index}`} d={path} />)}
                  </g>
                  <g className="discovery-points" aria-hidden="true">
                    {points.map((point) => <circle
                      key={point.planetName}
                      className={`discovery-footprint-point is-${point.facility}`}
                      cx={point.x}
                      cy={point.y}
                      r="2.15"
                      data-planet-name={point.planetName}
                      data-hostname={point.hostName}
                      data-facility={point.facility}
                      data-disc-facility={point.discFacility}
                      data-ra-deg={point.ra}
                      data-dec-deg={point.dec}
                    />)}
                  </g>
                </svg>
              </div>
              <div className="discovery-map-axis" aria-hidden="true"><span>← increasing RA</span><span>RA 0h · Dec 0° at centre</span><span>North ↑</span></div>
              <figcaption aria-live="polite">
                <strong>{points.length.toLocaleString('en-US')}</strong>
                <span><b>planet rows shown</b>{selectedFacility ? <>Exact <code>disc_facility</code> = “{selectedFacility.exactDiscFacility}”.</> : 'Every preserved planet row, including 2,109 from other facilities.'}</span>
              </figcaption>
            </figure>
          </div>

          <aside className="discovery-context" aria-label="Reading the discovery map">
            <span className="section-label">Mission history, written in the sky</span>
            <h3>Coverage leaves a signature.</h3>
            <p>Concentrations and arcs are real archive positions shaped by observing programmes—not a map of everywhere a world could be found.</p>
            <div className="discovery-mission-notes">
              {DISCOVERY_FOOTPRINTS.facilities.map((facility) => (
                <article key={facility.id} data-active={selection === 'all' || selection === facility.id}>
                  <h4><i className={`is-${facility.id}`} aria-hidden="true" />{facility.label}<span>{facility.rowCount.toLocaleString('en-US')} rows</span></h4>
                  <p>{facility.context}</p>
                  <a href={facility.sourceUrl} target="_blank" rel="noreferrer">NASA mission context <ArrowUpRight size={11} /></a>
                </article>
              ))}
            </div>
          </aside>
        </div>

        <footer className="discovery-footer">
          <p><strong>DERIVED projection · archive-reported rows.</strong> RA/Dec in decimal degrees; coordinate epoch/frame unspecified; coordinate uncertainties not retained. No propagation or epoch/frame transform. Planet rows, not unique stars: siblings overlap. No distances, sensitivity shading, completeness, detector boundaries, live status, or current census.</p>
          <a href={source.documentation} target="_blank" rel="noreferrer">NASA PSCompPars field definitions <ArrowUpRight size={12} /></a>
        </footer>
        <span className="sr-only">Projection dimensions {projection.width} by {projection.height}. Source retrieved {source.retrievedAt}.</span>
      </section>
    </div>
  );
}
