/**
 * Boundary-travel intent: a deliberate, decaying accumulator that turns
 * sustained scroll/pinch pressure past a place boundary into an explicit
 * navigation intent. It never maps input to physical distance or speed;
 * it only measures display-space gesture persistence so incidental wheel
 * ticks decay away instead of surprise-navigating the visitor.
 */

export type BoundaryDirection = 'out' | 'in';

export interface BoundaryIntentConfig {
  /** Accumulated input units required to confirm the crossing. */
  readonly thresholdUnits: number;
  /** Quiet period after the last input before decay begins, in milliseconds. */
  readonly idleGraceMs: number;
  /** Half-life of the accumulated units once decay begins, in milliseconds. */
  readonly decayHalfLifeMs: number;
}

export interface BoundaryIntentState {
  readonly direction: BoundaryDirection;
  readonly units: number;
  readonly lastAt: number;
}

export const DEFAULT_BOUNDARY_INTENT_CONFIG: BoundaryIntentConfig = {
  thresholdUnits: 4,
  idleGraceMs: 350,
  decayHalfLifeMs: 550,
};

/** Units below this floor are treated as no intent at all. */
const INTENT_FLOOR_UNITS = 0.05;

function assertValidUnits(units: number): void {
  if (!Number.isFinite(units) || units < 0) throw new Error(`Boundary intent units must be a finite non-negative number, received ${units}.`);
}

function assertValidNow(now: number): void {
  if (!Number.isFinite(now)) throw new Error(`Boundary intent timestamps must be finite, received ${now}.`);
}

/**
 * Apply one signed gesture contribution. A contribution in the opposite
 * direction replaces the intent instead of mixing directions, so an
 * explicit retreat cancels a partially gathered crossing immediately.
 */
export function applyBoundaryInput(
  state: BoundaryIntentState | null,
  direction: BoundaryDirection,
  units: number,
  now: number,
  config: BoundaryIntentConfig = DEFAULT_BOUNDARY_INTENT_CONFIG,
): BoundaryIntentState {
  assertValidUnits(units);
  assertValidNow(now);
  if (direction !== 'out' && direction !== 'in') throw new Error(`Boundary direction must be "out" or "in", received ${String(direction)}.`);
  const carried = state && state.direction === direction ? decayedUnits(state, now, config) : 0;
  return { direction, units: carried + units, lastAt: now };
}

/**
 * Advance decay to `now`. Returns null once the intent has effectively
 * dissolved, so callers can hide the cue and forget the gesture.
 */
export function decayBoundaryIntent(
  state: BoundaryIntentState,
  now: number,
  config: BoundaryIntentConfig = DEFAULT_BOUNDARY_INTENT_CONFIG,
): BoundaryIntentState | null {
  assertValidNow(now);
  const units = decayedUnits(state, now, config);
  if (units < INTENT_FLOOR_UNITS) return null;
  return { direction: state.direction, units, lastAt: state.lastAt };
}

/** Normalized progress toward the confirmed crossing, clamped to [0, 1]. */
export function boundaryScore(state: BoundaryIntentState, config: BoundaryIntentConfig = DEFAULT_BOUNDARY_INTENT_CONFIG): number {
  if (config.thresholdUnits <= 0) throw new Error(`Boundary threshold must be positive, received ${config.thresholdUnits}.`);
  return Math.min(1, Math.max(0, state.units / config.thresholdUnits));
}

/** Whether the intent has gathered enough sustained input to cross. */
export function boundaryReady(state: BoundaryIntentState, config: BoundaryIntentConfig = DEFAULT_BOUNDARY_INTENT_CONFIG): boolean {
  return boundaryScore(state, config) >= 1;
}

function decayedUnits(state: BoundaryIntentState, now: number, config: BoundaryIntentConfig): number {
  const idle = Math.max(0, now - state.lastAt - config.idleGraceMs);
  if (idle <= 0) return state.units;
  return state.units * 0.5 ** (idle / config.decayHalfLifeMs);
}
