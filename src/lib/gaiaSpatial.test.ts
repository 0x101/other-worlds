import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAIA_BY_ID, GAIA_REFERENCE_SOURCE_IDS, gaiaObserverViewAt, gaiaVisibleStars } from './gaia';
import { GaiaSpatialIndex } from './gaiaSpatial';

function cameraAt(x: number, y: number, z: number) {
  const camera = new THREE.PerspectiveCamera(46, 1440 / 960, 0.1, 500);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

function actualPoints(yearOffset = 0, observer: 'sun' | 'barnard' = 'sun') {
  return gaiaVisibleStars(observer).map((star) => ({
    sourceId: star.source_id,
    position: gaiaObserverViewAt(star, yearOffset, observer).displayPosition,
  }));
}

describe('Gaia spatially indexed exact-point LOD', () => {
  it('assigns every retained exact source once and conservatively culls the default camera', () => {
    const points = actualPoints();
    const index = new GaiaSpatialIndex(points);
    const selection = index.select(cameraAt(0, 7, 44), 960);
    const drawn = [...selection.fullDetailIndices, ...selection.reducedDetailIndices];
    expect(index.sourceIds).toHaveLength(384);
    expect(index.nodeCount).toBeGreaterThan(index.leafCount);
    expect(index.leafCount).toBeGreaterThan(1);
    expect(index.maxDepth).toBeLessThanOrEqual(6);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(drawn.length + selection.culledSources).toBe(384);
    expect(selection.culledSources).toBeGreaterThan(0);
    expect(selection.fullDetailIndices.length).toBeGreaterThan(0);
    expect(selection.reducedDetailIndices.length).toBeGreaterThan(0);
    expect(selection.visitedNodes).toBeLessThanOrEqual(index.nodeCount);
    expect(selection.culledNodes).toBeLessThanOrEqual(selection.visitedNodes);
  });

  it('uses projected node size for two exact-point detail tiers without aggregation', () => {
    const points = [
      { sourceId: '90071992547409930', position: { x: 0, y: 0, z: -5 } },
      { sourceId: '90071992547409931', position: { x: 0, y: 0, z: -100 } },
      { sourceId: '90071992547409932', position: { x: 1000, y: 0, z: -5 } },
    ];
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -1);
    const selection = new GaiaSpatialIndex(points, 1).select(camera, 1000);
    expect(selection.fullDetailIndices.map((index) => points[index].sourceId)).toEqual(['90071992547409930']);
    expect(selection.reducedDetailIndices.map((index) => points[index].sourceId)).toEqual(['90071992547409931']);
    expect(selection.culledSources).toBe(1);
    expect(points.every((point) => typeof point.sourceId === 'string')).toBe(true);
  });

  it('rebuilds only derived display indexing at selected time and from the Barnard observer', () => {
    const sourceId = GAIA_REFERENCE_SOURCE_IDS[0];
    const sun = actualPoints(1000, 'sun');
    const shifted = actualPoints(1000, 'barnard');
    const sunIndex = new GaiaSpatialIndex(sun);
    const shiftedIndex = new GaiaSpatialIndex(shifted);
    expect(sunIndex.sourceIds).toContain('4472832130942575872');
    expect(shiftedIndex.sourceIds).not.toContain('4472832130942575872');
    expect(shiftedIndex.sourceIds).toHaveLength(383);
    expect(shiftedIndex.sourceIds).toContain(sourceId);
    expect(shifted[shiftedIndex.sourceIds.indexOf(sourceId)].position).toEqual(gaiaObserverViewAt(GAIA_BY_ID.get(sourceId)!, 1000, 'barnard').displayPosition);
    const selection = shiftedIndex.select(cameraAt(0, 7, 44), 960);
    const drawn = [...selection.fullDetailIndices, ...selection.reducedDetailIndices];
    expect(drawn.length + selection.culledSources).toBe(383);
    expect(new Set(drawn.map((index) => shifted[index].sourceId)).size).toBe(drawn.length);
  });

  it('rejects duplicate identities and non-finite positions rather than inventing geometry', () => {
    const point = { sourceId: '1', position: { x: 0, y: 0, z: 0 } };
    expect(() => new GaiaSpatialIndex([point, point])).toThrow(/unique exact strings/);
    expect(() => new GaiaSpatialIndex([{ ...point, position: { x: Number.NaN, y: 0, z: 0 } }])).toThrow(/non-finite/);
    expect(() => new GaiaSpatialIndex([])).toThrow(/at least one/);
  });
});
