import type { PlanetRow } from '../types';
import type { GaiaObserver, GaiaStar } from './gaia';

export type InspectionKind = 'solar' | 'planet' | 'host' | 'gaia';
export type GaiaPointTier = 'full' | 'reduced';

export interface ObjectInspection {
  key: string;
  kind: InspectionKind;
  label: string;
  detail: string;
  actionable: boolean;
  planet?: PlanetRow;
  gaiaStar?: GaiaStar;
  sourceId?: string;
  tier?: GaiaPointTier;
}

export function solarInspection(name: string, heliocentricAu: number | null): ObjectInspection {
  const isSun = name === 'Sun';
  const isEarth = name === 'Earth';
  const distance = heliocentricAu === null ? null : `${heliocentricAu.toFixed(3)} au heliocentric`;
  return {
    key: `solar:${name}`,
    kind: 'solar',
    label: name,
    detail: isSun
      ? 'Our star · Solar model origin'
      : [isEarth ? 'You are here' : 'Planet', distance, 'derived selected-epoch model'].filter(Boolean).join(' · '),
    actionable: !isSun,
  };
}

export function planetInspection(planet: PlanetRow): ObjectInspection {
  return {
    key: `planet:${planet.pl_name}`,
    kind: 'planet',
    label: planet.pl_name,
    detail: `${planet.hostname} · archive orbit fields · illustrative phase`,
    actionable: true,
    planet,
  };
}

export function hostInspection(planet: PlanetRow, cataloguedWorlds: number): ObjectInspection {
  return {
    key: `host:${planet.hostname}`,
    kind: 'host',
    label: planet.hostname,
    detail: `NASA host · ${planet.sy_dist === null ? 'distance unknown' : `${planet.sy_dist.toFixed(2)} pc from Earth`} · ${cataloguedWorlds} catalogued ${cataloguedWorlds === 1 ? 'world' : 'worlds'}`,
    actionable: true,
    planet,
  };
}

export function gaiaInspection(star: GaiaStar, tier: GaiaPointTier, observer: GaiaObserver): ObjectInspection {
  return {
    key: `gaia:${star.source_id}`,
    kind: 'gaia',
    label: `Gaia DR3 ${star.source_id}`,
    detail: `${tier === 'reduced' ? 'Reduced' : 'Full'}-detail point · exact source · ${observer === 'barnard' ? 'derived Barnard-centred geometry' : `${star.r_med_geo.toFixed(2)} pc J2016.0 geometric median`}`,
    actionable: true,
    gaiaStar: star,
    sourceId: star.source_id,
    tier,
  };
}

export interface PointInspectionCandidate<T> {
  target: T;
  distanceToRay: number;
  cameraDistance: number;
}

/** Resolve overlapping point hits by pointer proximity, then camera depth for deterministic ties. */
export function nearestPointInspection<T>(candidates: readonly PointInspectionCandidate<T>[]): T | null {
  let nearest: PointInspectionCandidate<T> | null = null;
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.distanceToRay) || !Number.isFinite(candidate.cameraDistance)) continue;
    if (
      !nearest
      || candidate.distanceToRay < nearest.distanceToRay
      || (candidate.distanceToRay === nearest.distanceToRay && candidate.cameraDistance < nearest.cameraDistance)
    ) nearest = candidate;
  }
  return nearest?.target ?? null;
}

export interface InspectionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface InspectionPlacement {
  left: number;
  top: number;
  alignment: 'right' | 'left' | 'above' | 'below';
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

function overlapArea(a: InspectionRect, b: InspectionRect): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

/** Choose the lowest-obstruction nearby placement, clamped to the actual usable scene region. */
export function placeInspectionTooltip(
  anchor: { x: number; y: number },
  size: { width: number; height: number },
  frame: InspectionRect,
  obstacles: InspectionRect[] = [],
  gap = 14,
): InspectionPlacement {
  const candidates = ([
    { left: anchor.x + gap, top: anchor.y - size.height / 2, alignment: 'right' },
    { left: anchor.x - size.width - gap, top: anchor.y - size.height / 2, alignment: 'left' },
    { left: anchor.x - size.width / 2, top: anchor.y - size.height - gap, alignment: 'above' },
    { left: anchor.x - size.width / 2, top: anchor.y + gap, alignment: 'below' },
  ] satisfies InspectionPlacement[]).map((candidate) => ({
    ...candidate,
    left: clamp(candidate.left, frame.left, frame.right - size.width),
    top: clamp(candidate.top, frame.top, frame.bottom - size.height),
  }));
  let best = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const rect = { left: candidate.left, top: candidate.top, right: candidate.left + size.width, bottom: candidate.top + size.height };
    const obstruction = obstacles.reduce((sum, obstacle) => sum + overlapArea(rect, obstacle), 0);
    if (obstruction === 0) return candidate;
    const distance = Math.hypot(candidate.left + size.width / 2 - anchor.x, candidate.top + size.height / 2 - anchor.y);
    const score = obstruction * 1000 + distance;
    if (score < bestScore) { best = candidate; bestScore = score; }
  }
  return best;
}
