// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Catalogue, PlanetRow, Provenance } from '../types';
import { makePlanet } from '../test/fixtures';
import EvidencePanel from './EvidencePanel';

const provenance: Provenance = {
  title: 'Preserved test snapshot',
  sourceUrl: 'https://exoplanetarchive.ipac.caltech.edu/',
  requestUrl: 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=test',
  query: 'select test',
  fetchedAt: '2026-11-26T05:39:40.440Z',
  rowCount: 1,
  uniquePlanetCount: 1,
  uniqueSystemCount: 1,
  missing: {},
  missingValuePolicy: 'Nulls remain Unknown.',
  compositeCaveat: 'Values may come from different references and need not form a self-consistent parameter set.',
  attribution: 'NASA Exoplanet Archive',
};

function renderPanel(planet: PlanetRow) {
  const catalogue: Catalogue = {
    planets: [planet],
    byName: new Map([[planet.pl_name, planet]]),
    systems: new Map([[planet.hostname, [planet]]]),
  };
  return render(<EvidencePanel planet={planet} catalogue={catalogue} provenance={provenance} traceProvenance={provenance} trace={null} onClose={vi.fn()} />);
}

afterEach(cleanup);

describe('Observatory novice explanation', () => {
  it('starts collapsed, explains this world’s archive detection context, and preserves expert inspection', () => {
    renderPanel(makePlanet({
      pl_name: 'TRAPPIST-1 e', hostname: 'TRAPPIST-1', discoverymethod: 'Transit',
      tran_flag: 1, rv_flag: 0, pl_rade: 0.92, pl_bmasse: 0.692,
    }));
    const summary = screen.getByText('How do we know?');
    const details = summary.closest('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(screen.getByRole('button', { name: 'Raw JSON' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Open the exact base NASA TAP request' })).not.toBeNull();

    fireEvent.click(summary);
    expect(details?.open).toBe(true);
    expect(details?.textContent).toContain('For TRAPPIST-1 e, the archive lists Transit as the discovery method.');
    expect(details?.textContent).toContain('Positive detection flags: Transit.');
    expect(details?.textContent).toContain('not mean every parameter came from the same observation or publication');
    expect(details?.textContent).toContain('MEASURED means archive-reported here, not necessarily a direct instrument reading.');
    expect(details?.textContent).toContain('different references and need not be self-consistent');
    expect(details?.textContent).toContain('DERIVED marks calculations by Other Worlds');
    expect(details?.textContent).toContain('IMAGINED marks artistic surfaces, palettes, and scene choices, never an observed surface.');
    expect(details?.textContent).toContain('Missing inputs remain Unknown.');

    fireEvent.click(screen.getByRole('button', { name: /^DERIVED/ }));
    expect(details?.open).toBe(true);
    expect(screen.getByText('g = 9.80665 × pl_bmasse / pl_rade²')).not.toBeNull();
    fireEvent.click(summary);
    expect(details?.open).toBe(false);
    expect(screen.getByText('g = 9.80665 × pl_bmasse / pl_rade²')).not.toBeNull();
  });

  it('fails closed to unknown discovery context without inventing positive detections', () => {
    renderPanel(makePlanet({ discoverymethod: null }));
    const summary = screen.getByText('How do we know?');
    const details = summary.closest('details');
    fireEvent.click(summary);
    expect(details?.textContent).toContain('the archive lists Unknown as the discovery method.');
    expect(details?.textContent).toContain('No positive detection flags are present in this snapshot.');
    expect(details?.textContent).not.toContain('Positive detection flags:');
  });
});
