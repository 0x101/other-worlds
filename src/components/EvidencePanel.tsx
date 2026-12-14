import { useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown, Download, X } from 'lucide-react';
import type { Catalogue, EvidenceStatus, PlanetRow, Provenance, TraceabilityRow } from '../types';
import { detectionLabels, evidenceFor } from '../lib/evidence';
import { downloadText, rawExportDocument, rawPlanetRecord, recordsToCsv, safeFilename } from '../lib/exports';
import { useDialogFocus } from '../lib/useDialogFocus';

interface EvidencePanelProps {
  planet: PlanetRow;
  catalogue: Catalogue;
  provenance: Provenance;
  traceProvenance: Provenance;
  trace: TraceabilityRow | null;
  onClose: () => void;
}

const STATUS_COPY: Record<EvidenceStatus, string> = {
  MEASURED: 'Archive-reported source values. Some source fields are themselves modeled; read the notes.',
  DERIVED: 'Transparent calculations and display rules applied by Other Worlds.',
  IMAGINED: 'Deterministic artistic reconstruction — never an observation.',
};

export default function EvidencePanel({ planet, catalogue, provenance, traceProvenance, trace, onClose }: EvidencePanelProps) {
  const [status, setStatus] = useState<EvidenceStatus>('MEASURED');
  const dialogRef = useDialogFocus<HTMLElement>(onClose);
  const siblings = catalogue.systems.get(planet.hostname) ?? [planet];
  const evidence = useMemo(() => evidenceFor(planet, siblings, trace), [planet, siblings, trace]);
  const detections = detectionLabels(planet);
  const counts = useMemo(() => ({
    MEASURED: evidence.filter((item) => item.status === 'MEASURED').length,
    DERIVED: evidence.filter((item) => item.status === 'DERIVED').length,
    IMAGINED: evidence.filter((item) => item.status === 'IMAGINED').length,
  }), [evidence]);

  return (
    <div className="evidence-layer">
      <button className="evidence-backdrop" onClick={onClose} aria-label="Close evidence inspector" tabIndex={-1} />
      <aside ref={dialogRef} className="evidence-panel" role="dialog" aria-modal="true" aria-labelledby="evidence-title">
        <header className="evidence-header">
          <div><span className="section-label">Observatory / {planet.hostname}</span><h2 id="evidence-title">What do we know?</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close evidence"><X size={20} /></button>
        </header>
        <p className="evidence-intro">The portrait is a reconstruction. The evidence is not. Every available uncertainty, limit, and publication stays attached to its own parameter.</p>
        <details key={planet.pl_name} className="evidence-how">
          <summary>How do we know?<ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="evidence-how-body">
            <section>
              <h3>Begin with a detection</h3>
              <p>Telescopes record light, motion, images, or timing signals. For {planet.pl_name}, the archive lists <strong>{planet.discoverymethod ?? 'Unknown'}</strong> as the discovery method.</p>
              <p>{detections.length ? <>Positive detection flags: <strong>{detections.join(' · ')}</strong>.</> : 'No positive detection flags are present in this snapshot.'} They do not mean every parameter came from the same observation or publication.</p>
            </section>
            <section>
              <h3>Keep each value’s context</h3>
              <p><strong>MEASURED</strong> means archive-reported here, not necessarily a direct instrument reading. Researchers compare observations with physical models; equilibrium temperature, for example, is a modeled source value. Available uncertainties and publication links stay attached to each parameter. This composite row can combine different references and need not be self-consistent.</p>
            </section>
            <section>
              <h3>Separate evidence from illustration</h3>
              <p><strong>DERIVED</strong> marks calculations by Other Worlds—for example, surface gravity combines archive mass and radius. <strong>IMAGINED</strong> marks artistic surfaces, palettes, and scene choices, never an observed surface. Missing inputs remain <strong>Unknown</strong>.</p>
            </section>
          </div>
        </details>
        <div className="evidence-tabs" aria-label="Evidence categories">
          {(['MEASURED', 'DERIVED', 'IMAGINED'] as EvidenceStatus[]).map((name) => (
            <button key={name} className={status === name ? 'active' : ''} aria-pressed={status === name} onClick={() => setStatus(name)}>
              {name}<span>{counts[name]}</span>
            </button>
          ))}
        </div>
        <p className="status-copy">{STATUS_COPY[status]}</p>
        {status === 'MEASURED' && (
          <div className="detections"><span>Detection flags</span><p>{detections.length ? detections.join(' · ') : 'No positive detection flags in this snapshot'}</p></div>
        )}
        <dl className="evidence-list">
          {evidence.filter((item) => item.status === status).map((item) => (
            <div key={item.label} className={item.value === 'Unknown' ? 'is-unknown' : ''}>
              <dt>
                {item.label}
                <small>{item.source}</small>
                {item.reference && <small>{item.reference.url ? <a href={item.reference.url} target="_blank" rel="noreferrer">{item.reference.label} <ArrowUpRight size={11} /></a> : item.reference.label}</small>}
              </dt>
              <dd>{item.value}{item.note && <small>{item.note}</small>}</dd>
            </div>
          ))}
        </dl>
        <footer className="evidence-footer">
          <p>{provenance.compositeCaveat}</p>
          <p>Base snapshot: {new Date(provenance.fetchedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC · {provenance.rowCount.toLocaleString('en-US')} rows. Traceability companion: {new Date(traceProvenance.fetchedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC. Nulls remain Unknown.</p>
          <div className="export-actions" aria-label="Raw source exports">
            <button onClick={() => downloadText(`${safeFilename(planet.pl_name)}-raw.json`, JSON.stringify(rawExportDocument(planet, trace, provenance, traceProvenance), null, 2), 'application/json')}><Download size={14} />Raw JSON</button>
            <button onClick={() => downloadText(`${safeFilename(planet.pl_name)}-raw.csv`, recordsToCsv([rawPlanetRecord(planet, trace)]), 'text/csv;charset=utf-8')}><Download size={14} />Raw CSV</button>
          </div>
          <a href={provenance.requestUrl} target="_blank" rel="noreferrer">Open the exact base NASA TAP request <ArrowUpRight size={14} /></a>
          <a href={traceProvenance.requestUrl} target="_blank" rel="noreferrer">Open the traceability NASA TAP request <ArrowUpRight size={14} /></a>
        </footer>
      </aside>
    </div>
  );
}
