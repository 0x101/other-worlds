import { ArrowUpRight } from 'lucide-react';
import { GAIA_SURVEY_CONTEXT, GAIA_SURVEY_POINTS } from '../lib/gaiaSurvey';

export default function GaiaSurveyContext() {
  const { image } = GAIA_SURVEY_CONTEXT;
  return (
    <figure className="gaia-survey-context" data-status="DERIVED" data-reference-epoch="J2016.0" data-observer="Sun">
      <div className="gaia-survey-map">
        <img
          src={image.src}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          alt="Gaia full-sky source density in a Hammer projection: the Galactic plane crosses the centre and the Magellanic Clouds appear lower right. ESA states this EDR3 map is equally applicable to DR3."
        />
        <svg viewBox={`0 0 ${image.width} ${image.height}`} aria-hidden="true" data-projection="Hammer" data-coordinate-frame="Galactic" data-selection-count={GAIA_SURVEY_POINTS.length}>
          {GAIA_SURVEY_POINTS.map((point) => <circle
            key={point.sourceId}
            className="gaia-survey-selection-point"
            cx={point.x}
            cy={point.y}
            r={5.2}
            data-source-id={point.sourceId}
            data-galactic-l={point.l}
            data-galactic-b={point.b}
          />)}
        </svg>
      </div>
      <figcaption>
        <span className="gaia-survey-label">Derived survey context · fixed J2016.0 reference selection</span>
        <strong>A local window into an all-sky survey.</strong>
        <span>Gold points are the 384 retained stars at their original reference directions. No sky-region cutoff was applied; brightness, quality, distance, ordering, and row-limit selections still make this sample non-uniform and incomplete.</span>
        <span>The greyscale shows source density, not stellar brightness or your current view. Dust and Gaia’s scanning pattern shape the base map. Time and observer controls do not redraw it.</span>
      </figcaption>
      <nav className="gaia-survey-credit" aria-label="Gaia survey image credits">
        <a href={image.sourcePage} target="_blank" rel="noreferrer">ESA/Gaia/DPAC source <ArrowUpRight size={12} /></a>
        <a href={image.licenseUrl} target="_blank" rel="noreferrer">CC BY-SA 3.0 IGO <ArrowUpRight size={12} /></a>
      </nav>
    </figure>
  );
}
