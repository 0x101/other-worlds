import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOUNDARY_INTENT_CONFIG,
  applyBoundaryInput,
  boundaryReady,
  boundaryScore,
  decayBoundaryIntent,
} from './boundary-travel';

const config = DEFAULT_BOUNDARY_INTENT_CONFIG;

describe('boundary travel intent', () => {
  it('starts empty and stays below threshold after a single incidental tick', () => {
    const intent = applyBoundaryInput(null, 'out', 1, 1000, config);
    expect(intent.direction).toBe('out');
    expect(intent.units).toBe(1);
    expect(boundaryScore(intent, config)).toBe(0.25);
    expect(boundaryReady(intent, config)).toBe(false);
  });

  it('confirms the crossing only after sustained input in one direction', () => {
    let intent = applyBoundaryInput(null, 'out', 1, 1000, config);
    expect(boundaryReady(intent, config)).toBe(false);
    intent = applyBoundaryInput(intent, 'out', 1, 1100, config);
    intent = applyBoundaryInput(intent, 'out', 1, 1200, config);
    expect(boundaryReady(intent, config)).toBe(false);
    intent = applyBoundaryInput(intent, 'out', 1.2, 1300, config);
    expect(boundaryScore(intent, config)).toBe(1);
    expect(boundaryReady(intent, config)).toBe(true);
  });

  it('clamps the score at one instead of running past it', () => {
    const intent = applyBoundaryInput(null, 'in', 40, 1000, config);
    expect(boundaryScore(intent, config)).toBe(1);
    expect(boundaryReady(intent, config)).toBe(true);
  });

  it('cancels a gathered intent immediately when the direction reverses', () => {
    let intent = applyBoundaryInput(null, 'out', 3, 1000, config);
    intent = applyBoundaryInput(intent, 'in', 1, 1100, config);
    expect(intent.direction).toBe('in');
    expect(intent.units).toBe(1);
    expect(boundaryReady(intent, config)).toBe(false);
  });

  it('holds the intent through the idle grace period', () => {
    const intent = applyBoundaryInput(null, 'out', 2, 1000, config);
    const held = decayBoundaryIntent(intent, 1000 + config.idleGraceMs, config);
    expect(held?.units).toBe(2);
  });

  it('decays by the configured half-life once input stops', () => {
    const intent = applyBoundaryInput(null, 'out', 2, 1000, config);
    const decayed = decayBoundaryIntent(intent, 1000 + config.idleGraceMs + config.decayHalfLifeMs, config);
    expect(decayed?.units).toBeCloseTo(1, 12);
    expect(boundaryReady(decayed!, config)).toBe(false);
  });

  it('dissolves below the floor so incidental ticks never navigate', () => {
    const intent = applyBoundaryInput(null, 'out', 1, 1000, config);
    const dissolved = decayBoundaryIntent(intent, 1000 + config.idleGraceMs + config.decayHalfLifeMs * 6, config);
    expect(dissolved).toBeNull();
  });

  it('decays carried units before adding fresh input after a pause', () => {
    let intent = applyBoundaryInput(null, 'out', 2, 1000, config);
    intent = applyBoundaryInput(intent, 'out', 1, 1000 + config.idleGraceMs + config.decayHalfLifeMs, config);
    expect(intent.units).toBeCloseTo(2, 12);
  });

  it('rejects non-finite or negative contributions and timestamps', () => {
    expect(() => applyBoundaryInput(null, 'out', Number.NaN, 0, config)).toThrow(/finite non-negative/);
    expect(() => applyBoundaryInput(null, 'out', -1, 0, config)).toThrow(/finite non-negative/);
    expect(() => applyBoundaryInput(null, 'out', 1, Number.POSITIVE_INFINITY, config)).toThrow(/finite/);
  });

  it('rejects an unknown direction token instead of guessing', () => {
    expect(() => applyBoundaryInput(null, 'sideways' as never, 1, 0, config)).toThrow(/"out" or "in"/);
  });
});
