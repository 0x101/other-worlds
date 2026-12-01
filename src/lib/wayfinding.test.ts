import { describe, expect, it } from 'vitest';
import { makePlanet } from '../test/fixtures';
import { displayRangeFeedback, placeDirectionCue, systemHomeGeometry } from './wayfinding';

const frame = { left: 100, top: 100, right: 900, bottom: 700 };
const size = { width: 160, height: 48 };

describe('safe-frame home direction cues', () => {
  it('leaves an in-frame, front-facing target without an off-screen arrow', () => {
    expect(placeDirectionCue({ x: 500, y: 400, z: 0, behind: false }, frame, size)).toEqual({ left: 500, top: 400, angle: 0, offscreen: false });
  });

  it('places a right-hand target at the usable edge without overflowing the label', () => {
    const cue = placeDirectionCue({ x: 1200, y: 400, z: 0, behind: false }, frame, size);
    expect(cue.offscreen).toBe(true);
    expect(cue.angle).toBeCloseTo(0, 12);
    expect(cue.left + size.width).toBeLessThanOrEqual(frame.right);
    expect(cue.top).toBeGreaterThanOrEqual(frame.top);
    expect(cue.top + size.height).toBeLessThanOrEqual(frame.bottom);
  });

  it('reverses a behind-camera projection so the arrow points the way the visitor must turn', () => {
    const front = placeDirectionCue({ x: 1200, y: 400, z: 1, behind: false }, frame, size);
    const behind = placeDirectionCue({ x: 1200, y: 400, z: 1, behind: true }, frame, size);
    expect(front.angle).toBeCloseTo(0, 12);
    expect(Math.abs(behind.angle)).toBeCloseTo(Math.PI, 12);
    expect(behind.left).toBe(frame.left);
  });

  it('rejects collapsed frames instead of emitting a misleading pointer', () => {
    expect(() => placeDirectionCue({ x: 0, y: 0, z: 0, behind: false }, { ...frame, right: 100 }, size)).toThrow('positive area');
  });
});

describe('compressed display-range feedback', () => {
  it('distinguishes approach and recession using only a whole-place display ratio', () => {
    expect(displayRangeFeedback(40, 80, 50)).toEqual({ ratio: 0.5, travel: 'approaching', label: 'Approaching · 0.50× whole-place display range' });
    expect(displayRangeFeedback(90, 80, 80).label).toBe('Receding · 1.13× whole-place display range');
  });

  it('holds a quiet whole-place label at rest and retains small nonzero ratios', () => {
    expect(displayRangeFeedback(80, 80, 80).label).toBe('Whole place · 1.00× whole-place display range');
    expect(displayRangeFeedback(0.2, 80, 0.2).label).toBe('Holding view · 0.003× whole-place display range');
    expect(displayRangeFeedback(40, 80, 40).label).not.toContain('km');
    expect(displayRangeFeedback(40, 80, 40).label).not.toContain('au');
  });

  it('fails closed for invalid distances', () => {
    expect(() => displayRangeFeedback(0, 80)).toThrow('finite positive');
  });
});

describe('exoplanet Sunward geometry', () => {
  it('reverses archive RA/Dec and preserves the published Earth–system distance meaning', () => {
    const home = systemHomeGeometry(makePlanet({ ra: 0, dec: 0, sy_dist: 12.3456 }));
    expect(home.status).toBe('ready');
    expect(home.direction).toEqual({ x: -1, y: -0, z: -0 });
    expect(home.distancePc).toBe(12.3456);
    expect(home.label).toBe('Sun / home · 12.35 pc');
    expect(home.detail).toContain('published Earth–system value');
    expect(home.detail).toContain('not an observed sky');
  });

  it('keeps incomplete archive geometry explicitly unknown', () => {
    for (const planet of [makePlanet({ ra: null, dec: 20, sy_dist: 10 }), makePlanet({ ra: 20, dec: 20, sy_dist: null }), makePlanet({ ra: 20, dec: 20, sy_dist: -1 })]) {
      const home = systemHomeGeometry(planet);
      expect(home.status).toBe('unknown');
      expect(home.direction).toBeNull();
      expect(home.detail).toContain('no Sunward marker is invented');
    }
  });
});
