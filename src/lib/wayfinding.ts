import type { PlanetRow } from '../types';
import { archiveDirection } from './goldenPath';
import type { FrameRect } from './framing';

export interface ProjectedHomePoint {
  x: number;
  y: number;
  z: number;
  behind: boolean;
}

export interface DirectionCuePlacement {
  left: number;
  top: number;
  angle: number;
  offscreen: boolean;
}

function assertFrame(frame: FrameRect): void {
  if (![frame.left, frame.top, frame.right, frame.bottom].every(Number.isFinite) || frame.right <= frame.left || frame.bottom <= frame.top) {
    throw new Error('Direction cues require a finite frame with positive area.');
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

/** Place an edge cue in CSS pixels; reverse projected coordinates for a target behind the camera. */
export function placeDirectionCue(
  point: ProjectedHomePoint,
  frame: FrameRect,
  size: { width: number; height: number },
): DirectionCuePlacement {
  assertFrame(frame);
  if (![point.x, point.y, point.z, size.width, size.height].every(Number.isFinite) || size.width <= 0 || size.height <= 0) {
    throw new Error('Direction cues require a finite projection and positive label size.');
  }
  const inside = !point.behind && point.z >= -1 && point.z <= 1 && point.x >= frame.left && point.x <= frame.right && point.y >= frame.top && point.y <= frame.bottom;
  if (inside) return { left: point.x, top: point.y, angle: 0, offscreen: false };
  const centerX = (frame.left + frame.right) / 2;
  const centerY = (frame.top + frame.bottom) / 2;
  let dx = point.x - centerX;
  let dy = point.y - centerY;
  if (point.behind) { dx = -dx; dy = -dy; }
  if (Math.abs(dx) + Math.abs(dy) < 1e-9) { dx = 0; dy = -1; }
  const candidates: number[] = [];
  if (dx > 0) candidates.push((frame.right - centerX) / dx);
  if (dx < 0) candidates.push((frame.left - centerX) / dx);
  if (dy > 0) candidates.push((frame.bottom - centerY) / dy);
  if (dy < 0) candidates.push((frame.top - centerY) / dy);
  const scale = Math.min(...candidates.filter((value) => Number.isFinite(value) && value >= 0));
  const edgeX = centerX + dx * scale;
  const edgeY = centerY + dy * scale;
  return {
    left: clamp(edgeX - size.width / 2, frame.left, frame.right - size.width),
    top: clamp(edgeY - size.height / 2, frame.top, frame.bottom - size.height),
    angle: Math.atan2(dy, dx),
    offscreen: true,
  };
}

export type CameraTravel = 'approaching' | 'receding' | 'holding';

/** Describe only camera range relative to a whole-place fit; never convert compressed units to physical distance. */
export function displayRangeFeedback(currentDistance: number, wholePlaceDistance: number, previousDistance = currentDistance): {
  ratio: number;
  travel: CameraTravel;
  label: string;
} {
  if (![currentDistance, wholePlaceDistance, previousDistance].every(Number.isFinite) || currentDistance <= 0 || wholePlaceDistance <= 0 || previousDistance <= 0) {
    throw new Error('Display range requires finite positive camera distances.');
  }
  const ratio = currentDistance / wholePlaceDistance;
  const change = (currentDistance - previousDistance) / wholePlaceDistance;
  const travel: CameraTravel = change < -0.001 ? 'approaching' : change > 0.001 ? 'receding' : 'holding';
  const prefix = travel === 'approaching' ? 'Approaching' : travel === 'receding' ? 'Receding' : Math.abs(ratio - 1) < 0.01 ? 'Whole place' : 'Holding view';
  const formattedRatio = ratio < 0.1 ? ratio.toFixed(3) : ratio.toFixed(2);
  return { ratio, travel, label: `${prefix} · ${formattedRatio}× whole-place display range` };
}

export type SystemHomeGeometry = {
  status: 'ready';
  direction: { x: number; y: number; z: number };
  distancePc: number;
  label: string;
  detail: string;
} | {
  status: 'unknown';
  direction: null;
  distancePc: null;
  label: string;
  detail: string;
};

/** Reverse the archive Sun→host direction; retain the published Earth–system distance meaning. */
export function systemHomeGeometry(planet: PlanetRow): SystemHomeGeometry {
  const towardHost = archiveDirection(planet);
  if (!towardHost || planet.sy_dist === null) {
    return {
      status: 'unknown',
      direction: null,
      distancePc: null,
      label: 'Home direction unknown',
      detail: 'Complete NASA archive RA/Dec and positive system distance are unavailable; no Sunward marker is invented.',
    };
  }
  return {
    status: 'ready',
    direction: { x: -towardHost.x, y: -towardHost.y, z: -towardHost.z },
    distancePc: planet.sy_dist,
    label: `Sun / home · ${planet.sy_dist.toFixed(2)} pc`,
    detail: 'Sunward reverses the host’s preserved NASA RA/Dec direction. Distance is the published Earth–system value; marker range is compressed and this is not an observed sky.',
  };
}
