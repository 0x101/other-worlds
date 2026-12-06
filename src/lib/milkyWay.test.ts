import { describe, expect, it } from 'vitest';
import manifest from '../data/milky-way-context.json';
import { MILKY_WAY_CONTEXT, parseMilkyWayContext } from './milkyWay';

describe('Milky Way exterior context', () => {
  it('pins the exact licensed local artwork and source-retained Solar System annotation', () => {
    expect(MILKY_WAY_CONTEXT.status).toBe('IMAGINED');
    expect(MILKY_WAY_CONTEXT.created).toBe('2025-01');
    expect(MILKY_WAY_CONTEXT.retrievedAt).toBe('2026-12-06T07:30:24Z');
    expect(MILKY_WAY_CONTEXT.image).toMatchObject({
      src: '/images/milky-way-gaia-2025-labelled.jpg',
      width: 1000,
      height: 1000,
      bytes: 263800,
      sha256: '0f61d00711f9989e717a66a85d5deff3f7106849300ebaf2c79e5e615245e344',
      credit: 'ESA/Gaia/DPAC, Stefan Payne-Wardenaar',
      license: 'CC BY-SA 3.0 IGO',
      orientation: 'FACE_ON',
      labels: 'SOURCE_RETAINED',
      modification: 'NONE',
    });
    expect(MILKY_WAY_CONTEXT.subject.solarSystemLocation).toBe('SOURCE_ANNOTATED');
    expect(parseMilkyWayContext(manifest)).toEqual(MILKY_WAY_CONTEXT);
  });

  it('fails closed when scientific status, provenance, or integration boundaries drift', () => {
    expect(() => parseMilkyWayContext({ ...manifest, status: 'DERIVED' })).toThrow(/imagined/);
    expect(() => parseMilkyWayContext({ ...manifest, image: { ...manifest.image, license: 'unknown' } })).toThrow(/license/);
    expect(() => parseMilkyWayContext({ ...manifest, image: { ...manifest.image, modification: 'CROPPED' } })).toThrow(/unmodified-image/);
    expect(() => parseMilkyWayContext({ ...manifest, subject: { ...manifest.subject, solarSystemLocation: 'APPLICATION_PIXEL_OVERLAY' } })).toThrow(/Solar System annotation/);
    expect(() => parseMilkyWayContext({ ...manifest, subject: { ...manifest.subject, observedExteriorPhotograph: true } })).toThrow(/observed/);
    expect(() => parseMilkyWayContext({ ...manifest, subject: { ...manifest.subject, completeStructureSolution: true } })).toThrow(/structure/);
    expect(() => parseMilkyWayContext({ ...manifest, integration: { ...manifest.integration, newView: true } })).toThrow(/disconnected view/);
    expect(() => parseMilkyWayContext({ ...manifest, integration: { ...manifest.integration, runtimeRemoteAsset: true } })).toThrow(/remote runtime asset/);
  });
});
