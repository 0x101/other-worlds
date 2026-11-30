import * as THREE from 'three';

export interface GaiaSpatialPoint {
  sourceId: string;
  position: { x: number; y: number; z: number };
}

interface GaiaSpatialNode {
  center: THREE.Vector3;
  radius: number;
  sourceIndices: number[];
  children: GaiaSpatialNode[];
}

export const GAIA_SPATIAL_LEAF_SIZE = 6;
export const GAIA_SPATIAL_MAX_DEPTH = 6;
export const GAIA_LOD_FULL_MIN_PIXELS = 64;
// Greater than the neighbourhood raycast threshold, so edge sprites remain pickable.
export const GAIA_SPATIAL_GUARD_RADIUS = 0.5;

export interface GaiaSpatialSelection {
  fullDetailIndices: number[];
  reducedDetailIndices: number[];
  culledSources: number;
  visitedNodes: number;
  culledNodes: number;
}

/**
 * A bounded display-space octree. It indexes the already-derived render positions;
 * physical parsec vectors and published distance intervals are never replaced.
 * Both LOD tiers retain every visible source as an individual exact-ID point.
 */
export class GaiaSpatialIndex {
  private readonly root: GaiaSpatialNode;
  readonly sourceIds: string[];
  readonly nodeCount: number;
  readonly leafCount: number;
  readonly maxDepth: number;

  constructor(
    readonly points: readonly GaiaSpatialPoint[],
    readonly leafSize = GAIA_SPATIAL_LEAF_SIZE,
    readonly depthLimit = GAIA_SPATIAL_MAX_DEPTH,
  ) {
    if (!points.length) throw new Error('Gaia spatial index requires at least one retained source.');
    if (!Number.isSafeInteger(leafSize) || leafSize < 1) throw new Error('Gaia spatial leaf size must be a positive integer.');
    if (!Number.isSafeInteger(depthLimit) || depthLimit < 0) throw new Error('Gaia spatial depth limit must be a non-negative integer.');
    const ids = new Set<string>();
    points.forEach((point) => {
      if (typeof point.sourceId !== 'string' || !point.sourceId || ids.has(point.sourceId)) throw new Error('Gaia spatial source IDs must be unique exact strings.');
      if (![point.position.x, point.position.y, point.position.z].every(Number.isFinite)) throw new Error(`${point.sourceId}: non-finite Gaia display position.`);
      ids.add(point.sourceId);
    });
    this.sourceIds = points.map((point) => point.sourceId);
    let nodeCount = 0;
    let leafCount = 0;
    let maxDepth = 0;
    const build = (sourceIndices: number[], depth: number): GaiaSpatialNode => {
      nodeCount += 1;
      maxDepth = Math.max(maxDepth, depth);
      const bounds = new THREE.Box3();
      sourceIndices.forEach((index) => {
        const position = points[index].position;
        bounds.expandByPoint(new THREE.Vector3(position.x, position.y, position.z));
      });
      const center = bounds.getCenter(new THREE.Vector3());
      const radius = sourceIndices.reduce((largest, index) => {
        const position = points[index].position;
        return Math.max(largest, center.distanceTo(new THREE.Vector3(position.x, position.y, position.z)));
      }, 0);
      const node: GaiaSpatialNode = { center, radius, sourceIndices, children: [] };
      if (sourceIndices.length <= leafSize || depth >= depthLimit) {
        leafCount += 1;
        return node;
      }
      const octants: number[][] = Array.from({ length: 8 }, () => []);
      sourceIndices.forEach((index) => {
        const position = points[index].position;
        const octant = (position.x > center.x ? 1 : 0) | (position.y > center.y ? 2 : 0) | (position.z > center.z ? 4 : 0);
        octants[octant].push(index);
      });
      node.children = octants.filter((indices) => indices.length > 0).map((indices) => build(indices, depth + 1));
      return node;
    };
    this.root = build(points.map((_, index) => index), 0);
    this.nodeCount = nodeCount;
    this.leafCount = leafCount;
    this.maxDepth = maxDepth;
  }

  select(camera: THREE.PerspectiveCamera, viewportHeight: number): GaiaSpatialSelection {
    if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) throw new Error('Gaia spatial selection requires a positive viewport height.');
    camera.updateMatrixWorld();
    const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(projection);
    const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
    const guardedSphere = new THREE.Sphere();
    const fullDetailIndices: number[] = [];
    const reducedDetailIndices: number[] = [];
    let culledSources = 0;
    let visitedNodes = 0;
    let culledNodes = 0;
    const fovRadians = THREE.MathUtils.degToRad(camera.fov);
    const visit = (node: GaiaSpatialNode): void => {
      visitedNodes += 1;
      guardedSphere.center.copy(node.center);
      guardedSphere.radius = node.radius + GAIA_SPATIAL_GUARD_RADIUS;
      if (!frustum.intersectsSphere(guardedSphere)) {
        culledNodes += 1;
        culledSources += node.sourceIndices.length;
        return;
      }
      if (node.children.length) {
        node.children.forEach(visit);
        return;
      }
      const distance = Math.max(camera.near, cameraPosition.distanceTo(node.center));
      const radius = Math.max(GAIA_SPATIAL_GUARD_RADIUS, node.radius);
      const projectedDiameter = 2 * Math.atan2(radius, distance) * viewportHeight / fovRadians;
      const target = projectedDiameter >= GAIA_LOD_FULL_MIN_PIXELS ? fullDetailIndices : reducedDetailIndices;
      target.push(...node.sourceIndices);
    };
    visit(this.root);
    fullDetailIndices.sort((a, b) => a - b);
    reducedDetailIndices.sort((a, b) => a - b);
    return { fullDetailIndices, reducedDetailIndices, culledSources, visitedNodes, culledNodes };
  }
}
