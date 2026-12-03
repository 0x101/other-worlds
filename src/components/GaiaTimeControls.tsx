import { ChevronLeft, ChevronRight, Compass, Orbit, RotateCcw } from 'lucide-react';
import {
  GAIA_MAX_YEAR_OFFSET,
  GAIA_MIN_YEAR_OFFSET,
  GAIA_YEAR_STEP,
  formatGaiaTime,
  shiftGaiaYearOffset,
  type GaiaObserver,
} from '../lib/gaia';

interface GaiaTimeControlsProps {
  offset: number;
  observer: GaiaObserver;
  galacticFrame: boolean;
  staticMode: boolean;
  suppressed?: boolean;
  onOffset: (offset: number) => void;
  onObserver: (observer: GaiaObserver) => void;
  onGalacticFrame: (on: boolean) => void;
}

export default function GaiaTimeControls({ offset, observer, galacticFrame, staticMode, suppressed = false, onOffset, onObserver, onGalacticFrame }: GaiaTimeControlsProps) {
  const shifted = observer === 'barnard';
  return (
    <section className={`gaia-time ${suppressed ? 'gaia-time-suppressed' : ''}`} aria-label="Gaia proper-motion selected-time controls">
      <div className="gaia-time-readout">
        <span>Derived sky · selected time · observer <strong>{shifted ? 'Barnard’s Star' : 'Sun'}</strong></span>
        <output aria-live="polite">{formatGaiaTime(offset)}</output>
      </div>
      <div className="gaia-time-actions">
        <button className="icon-button" onClick={() => onOffset(shiftGaiaYearOffset(offset, -GAIA_YEAR_STEP))} disabled={offset === GAIA_MIN_YEAR_OFFSET} aria-label="Previous 1,000 years" title="One thousand Julian years earlier"><ChevronLeft size={17} /></button>
        <button className="icon-button" onClick={() => onOffset(shiftGaiaYearOffset(offset))} disabled={offset === GAIA_MAX_YEAR_OFFSET} aria-label="Next 1,000 years" title="One thousand Julian years later"><ChevronRight size={17} /></button>
        <button className="text-button gaia-reset" onClick={() => onOffset(0)} disabled={offset === 0} aria-label="Reset to Gaia J2016.0"><RotateCcw size={14} /><span>Reference epoch</span></button>
        <button className="text-button gaia-observer-toggle" aria-label={shifted ? 'Return to the Sun observer' : 'Observe from Barnard’s Star'} aria-pressed={shifted} onClick={() => onObserver(shifted ? 'sun' : 'barnard')}><Orbit size={14} /><span>{shifted ? 'Sun' : 'Barnard’s Star'}</span></button>
        <button className="text-button gaia-frame-toggle" aria-label={galacticFrame ? 'Hide the Galactic frame guides' : 'Show the Galactic frame guides'} aria-pressed={galacticFrame} title="Derived IAU Galactic orientation: the b = 0 equator direction circle and the Sun-defined centre direction. Definitional geometry, not an observed structure." onClick={() => onGalacticFrame(!galacticFrame)}><Compass size={14} /><span>Galactic frame</span></button>
      </div>
      <label className="gaia-time-slider">Years from Gaia J2016.0
        <input
          type="range"
          min={GAIA_MIN_YEAR_OFFSET}
          max={GAIA_MAX_YEAR_OFFSET}
          step="1"
          value={offset}
          aria-valuetext={formatGaiaTime(offset)}
          onChange={(event) => onOffset(Number(event.target.value))}
        />
      </label>
      <div className="gaia-time-bounds" aria-hidden="true"><span>−10,000</span><span>J2016.0</span><span>+10,000</span></div>
      <p role="status">{shifted ? 'Observer-relative geometry · illustrative thread · no light-time or aberration.' : 'Transverse-motion approximation · not a live sky.'}{staticMode ? ` Still reconstruction · ${shifted ? 'same observer-relative derivation' : 'same derived directions'}.` : ''}</p>
    </section>
  );
}
