import { describe, expect, it, vi } from 'vitest';
import type { Provenance, ViewName } from '../types';
import { createCatalogueLoader, viewRequiresCatalogue } from './catalogueLoader';

const planet = { pl_name: 'Alpha b', hostname: 'Alpha', pl_rade: 0.92, pl_bmasse: null };
const trace = { pl_name: 'Alpha b', hostname: 'Alpha', pl_rade: 0.92, pl_bmasse: null };
const provenance: Provenance = {
  title: 'Test preserved snapshot',
  sourceUrl: 'https://example.test/source',
  requestUrl: 'https://example.test/request',
  query: 'test query',
  fetchedAt: '2026-11-26T00:00:00.000Z',
  rowCount: 1,
  uniquePlanetCount: 1,
  uniqueSystemCount: 1,
  missing: {},
  missingValuePolicy: 'Null remains unknown.',
  compositeCaveat: 'Test fixture.',
  attribution: 'Test source.',
};

type Endpoint = 'catalogue' | 'provenance' | 'traceability' | 'traceProvenance';
const endpoints: [suffix: string, endpoint: Endpoint][] = [
  ['data/pscomppars.json', 'catalogue'],
  ['data/provenance.json', 'provenance'],
  ['data/pscomppars-traceability.json', 'traceability'],
  ['data/traceability-provenance.json', 'traceProvenance'],
];

function payload(endpoint: Endpoint): unknown {
  if (endpoint === 'catalogue') return [planet];
  if (endpoint === 'traceability') return [trace];
  return provenance;
}

function successfulFetch() {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const match = endpoints.find(([suffix]) => url.endsWith(suffix));
    if (!match) throw new Error(`Unexpected fixture URL: ${url}`);
    return new Response(JSON.stringify(payload(match[1])), { status: 200 });
  });
}

describe('catalogue route requirements', () => {
  it('keeps Earth and Solar independent while every remote destination requires the complete snapshot', () => {
    const expected: Record<ViewName, boolean> = {
      earth: false,
      solar: false,
      neighbourhood: true,
      atlas: true,
      system: true,
      planet: true,
      lookback: true,
    };
    for (const view of Object.keys(expected) as ViewName[]) expect(viewRequiresCatalogue(view)).toBe(expected[view]);
  });
});

describe('session catalogue transaction', () => {
  it('deduplicates concurrent callers into one four-request transaction', async () => {
    const fetcher = successfulFetch();
    const load = createCatalogueLoader(fetcher, '/');
    const first = load();
    const second = load();
    expect(second).toBe(first);
    const [firstSnapshot, secondSnapshot] = await Promise.all([first, second]);
    expect(secondSnapshot).toBe(firstSnapshot);
    expect(firstSnapshot.catalogue.byName.get('Alpha b')?.pl_rade).toBe(0.92);
    expect(fetcher).toHaveBeenCalledTimes(4);
    for (const [suffix] of endpoints) expect(fetcher.mock.calls.filter(([input]) => String(input).endsWith(suffix))).toHaveLength(1);
  });

  it('retains a fulfilled snapshot and all four provenance-bearing results', async () => {
    const fetcher = successfulFetch();
    const load = createCatalogueLoader(fetcher, '/');
    const snapshot = await load();
    expect(snapshot.provenance).toMatchObject({ rowCount: 1, fetchedAt: provenance.fetchedAt });
    expect(snapshot.traceProvenance).toMatchObject({ rowCount: 1 });
    expect(snapshot.traceability.byName.get('Alpha b')?.measurements.pl_rade.value).toBe(0.92);
    expect(await load()).toBe(snapshot);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it.each([
    { name: 'HTTP', endpoint: 'catalogue' as Endpoint, override: { status: 503 }, error: 'Catalogue request failed (503)' },
    { name: 'catalogue parse', endpoint: 'catalogue' as Endpoint, override: { body: [] }, error: 'Catalogue is empty' },
    { name: 'catalogue integrity', endpoint: 'provenance' as Endpoint, override: { body: { ...provenance, rowCount: 2 } }, error: 'Snapshot integrity mismatch' },
    { name: 'traceability integrity', endpoint: 'traceProvenance' as Endpoint, override: { body: { ...provenance, rowCount: 2 } }, error: 'Traceability snapshot integrity mismatch' },
    { name: 'traceability identity', endpoint: 'traceability' as Endpoint, override: { body: [{ ...trace, pl_name: 'Other b' }] }, error: 'identity mismatch' },
    { name: 'source-value', endpoint: 'traceability' as Endpoint, override: { body: [{ ...trace, pl_rade: 1 }] }, error: 'value mismatch' },
  ])('evicts a rejected $name attempt and permits a fresh complete retry', async ({ endpoint, override, error }) => {
    let rejectAttempt = true;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const match = endpoints.find(([suffix]) => url.endsWith(suffix));
      if (!match) throw new Error(`Unexpected fixture URL: ${url}`);
      if (rejectAttempt && match[1] === endpoint) {
        if ('status' in override) return new Response(null, { status: override.status });
        return new Response(JSON.stringify(override.body), { status: 200 });
      }
      return new Response(JSON.stringify(payload(match[1])), { status: 200 });
    });
    const load = createCatalogueLoader(fetcher, '/');
    await expect(load()).rejects.toThrow(error);
    rejectAttempt = false;
    const recovered = await load();
    expect(recovered.catalogue.planets).toHaveLength(1);
    expect(recovered.traceability.rows).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(8);
  });
});
