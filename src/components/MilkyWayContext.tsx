import { ArrowUpRight } from 'lucide-react';
import { MILKY_WAY_CONTEXT } from '../lib/milkyWay';

export default function MilkyWayContext() {
  const { image, created } = MILKY_WAY_CONTEXT;
  return (
    <figure className="milky-way-context" data-status="IMAGINED" data-artwork-date={created} data-solar-system-location="SOURCE_ANNOTATED">
      <a className="milky-way-artwork" href={image.src} target="_blank" rel="noreferrer" aria-label="Open the full-size Milky Way artwork">
        <img
          src={image.src}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          alt="Face-on artist’s impression of the Milky Way informed by Gaia, with labelled spiral arms, central bar, scale rings, and the Sun marked below the Galactic centre. This is not an exterior photograph."
        />
      </a>
      <figcaption>
        <span className="milky-way-label">Imagined exterior · January 2025 · Gaia-informed artwork</span>
        <strong>Our neighbourhood belongs to something larger.</strong>
        <span>The Sun is marked below the Galactic centre. Every retained neighbour in this journey belongs to the same galaxy—but nobody has photographed the Milky Way from outside.</span>
        <span>This artist’s impression incorporates Gaia results. Its distant regions remain educated guesses from incomplete data, not a solved structure or an observed surface. Time, observer, and camera controls do not redraw it.</span>
      </figcaption>
      <nav className="milky-way-credit" aria-label="Milky Way artwork sources">
        <a href={image.sourcePage} target="_blank" rel="noreferrer">ESA/Gaia/DPAC artwork &amp; model <ArrowUpRight size={12} /></a>
        <a href={image.licenseUrl} target="_blank" rel="noreferrer">CC BY-SA 3.0 IGO <ArrowUpRight size={12} /></a>
      </nav>
    </figure>
  );
}
