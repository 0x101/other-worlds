import type { Catalogue, Provenance, TraceabilityCatalogue, ViewName } from '../types';
import { parseCatalogue } from './catalogue';
import { parseTraceability, validateTraceability } from './traceability';

/** Internal renderer input only; catalogue-dependent views fail closed while this is in use. */
export const EMPTY_CATALOGUE: Catalogue = { planets: [], byName: new Map(), systems: new Map() };

export function viewRequiresCatalogue(view: ViewName): boolean {
  return view !== 'earth' && view !== 'solar';
}

export interface LoadedCatalogueSnapshot {
  catalogue: Catalogue;
  provenance: Provenance;
  traceability: TraceabilityCatalogue;
  traceProvenance: Provenance;
}

async function responseJson(response: Response, label: string): Promise<unknown> {
  if (!response.ok) throw new Error(`${label} request failed (${response.status}).`);
  return response.json();
}

/** One session-scoped transaction: deduplicate callers, retain success, and permit retry after failure. */
export function createCatalogueLoader(fetcher: typeof fetch = fetch, baseUrl = import.meta.env.BASE_URL): () => Promise<LoadedCatalogueSnapshot> {
  let pending: Promise<LoadedCatalogueSnapshot> | null = null;
  return () => {
    if (!pending) pending = (async () => {
      try {
        const [raw, source, traceRaw, traceSource] = await Promise.all([
          fetcher(`${baseUrl}data/pscomppars.json`).then((response) => responseJson(response, 'Catalogue')),
          fetcher(`${baseUrl}data/provenance.json`).then((response) => responseJson(response, 'Provenance')),
          fetcher(`${baseUrl}data/pscomppars-traceability.json`).then((response) => responseJson(response, 'Traceability')),
          fetcher(`${baseUrl}data/traceability-provenance.json`).then((response) => responseJson(response, 'Traceability provenance')),
        ]) as [unknown, Provenance, unknown, Provenance];
        const catalogue = parseCatalogue(raw);
        const traceability = parseTraceability(traceRaw);
        if (catalogue.planets.length !== source.rowCount) throw new Error(`Snapshot integrity mismatch: ${catalogue.planets.length} rows loaded, ${source.rowCount} expected.`);
        if (traceability.rows.length !== traceSource.rowCount) throw new Error(`Traceability snapshot integrity mismatch: ${traceability.rows.length} rows loaded, ${traceSource.rowCount} expected.`);
        validateTraceability(catalogue, traceability);
        return { catalogue, provenance: source, traceability, traceProvenance: traceSource };
      } catch (error) {
        pending = null;
        throw error;
      }
    })();
    return pending;
  };
}

export const loadCatalogueSnapshot = createCatalogueLoader();
