import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import type { PlanetRow } from '../types';
import { earthComparisonFor, wonderFor } from '../lib/wonder';

interface WonderPanelProps {
  planet: PlanetRow;
  onOpenEvidence: () => void;
}

export default function WonderPanel({ planet, onOpenEvidence }: WonderPanelProps) {
  const wonder = wonderFor(planet);
  const comparison = planet.pl_name === 'TRAPPIST-1 e' ? earthComparisonFor(planet) : null;
  const [comparing, setComparing] = useState(false);
  const comparisonId = `${useId()}-earth-comparison`;
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => setComparing(false), [planet.pl_name]);
  useEffect(() => { if (panelRef.current) panelRef.current.scrollTop = 0; }, [comparing, planet.pl_name]);

  return (
    <aside ref={panelRef} className={`wonder-panel${comparing ? ' is-comparing' : ''}`} aria-labelledby="wonder-title">
      <span className="section-label">Wonder / a field guide</span>
      <h2 id="wonder-title">Begin with what we know.</h2>
      <p className="wonder-summary">{wonder.summary}</p>
      {comparison && (
        <button
          type="button"
          className="earth-comparison-toggle"
          aria-expanded={comparing}
          aria-controls={comparisonId}
          onClick={() => setComparing((current) => !current)}
        >
          {comparing ? 'Back to world evidence' : 'Compare with Earth'}
          <ArrowLeftRight size={14} aria-hidden="true" />
        </button>
      )}
      {comparison && comparing ? (
        <section id={comparisonId} className="earth-comparison" aria-label={`${planet.pl_name} compared with Earth`}>
          <p className="earth-comparison-lede">
            <span className="evidence-chip derived">DERIVED</span>
            <strong>{comparison.orbitsPerEarthYear === null ? 'Orbital rhythm unknown' : `≈ ${comparison.orbitsPerEarthYear.toLocaleString('en-US', { maximumFractionDigits: 1 })} orbits in one Earth year`}</strong>
            <small>{comparison.orbitsPerEarthYear === null ? 'A positive archive orbital period is required.' : `${planet.pl_orbper?.toLocaleString('en-US', { maximumFractionDigits: 6 }) ?? 'Unknown'} days around its host; Earth reference: 365.25 days.`}</small>
          </p>
          <table>
            <caption className="sr-only">{planet.pl_name} beside Earth</caption>
            <thead><tr><th scope="col">Measure</th><th scope="col">{planet.pl_name}</th><th scope="col">Earth</th></tr></thead>
            <tbody>
              {comparison.rows.map((row) => (
                <tr key={row.id} data-comparison-row={row.id}>
                  <th scope="row">{row.label}<small><span className={`evidence-chip ${row.status.toLowerCase()}`}>{row.status}</span>{row.source}</small></th>
                  <td className={row.value === 'Unknown' ? 'is-unknown' : undefined}>{row.value}</td>
                  <td>{row.earthValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="earth-comparison-unknown"><strong>Unknown from these fields</strong>Atmosphere, surface conditions, oceans, and life. Similar size is not evidence of habitability; the portrait is IMAGINED.</p>
          <p className="earth-comparison-note">Rounded archive values; Earth = 1 is the comparison unit. Open the Observatory for full precision, uncertainties, publications, and composite-table limits.</p>
        </section>
      ) : (
        <dl className="wonder-facts">
          {wonder.facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}<span className={`evidence-chip ${fact.status.toLowerCase()}`}>{fact.status}</span></dt>
              <dd>{fact.value}<small>{fact.explanation}</small></dd>
            </div>
          ))}
        </dl>
      )}
      <div className="wonder-provenance">
        <span><i className="measured" />Archive evidence</span><span><i className="imagined" />Portrait art</span>
      </div>
      <button className="text-button" onClick={onOpenEvidence}>Trace every value in the Observatory <ArrowUpRight size={14} /></button>
    </aside>
  );
}
