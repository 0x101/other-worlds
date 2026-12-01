import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { dampingFactorForDelta, fitPerspectiveDistance, perspectiveViewOffset, type FrameRect } from './framing';

const desktopFrame: FrameRect = { left: 520, top: 112, right: 1392, bottom: 872 };
const tallFrame: FrameRect = { left: 500, top: 112, right: 1112, bottom: 1230 };

describe('aspect and safe-area camera framing', () => {
  it('fits the same bounding sphere farther away when the usable frame contracts', () => {
    const desktop = fitPerspectiveDistance(2.055, desktopFrame, 1440, 960, 46);
    const tall = fitPerspectiveDistance(2.055, tallFrame, 1160, 1348, 46);
    const smaller = fitPerspectiveDistance(2.055, { ...desktopFrame, right: 1000 }, 1440, 960, 46);
    expect(desktop).toBeGreaterThan(2.055);
    expect(tall).toBeGreaterThan(2.055);
    expect(smaller).toBeGreaterThan(desktop);
    expect(fitPerspectiveDistance(26, desktopFrame, 1440, 960, 46)).toBeGreaterThan(desktop);
  });

  it('projects the orbit target to the safe-frame centre, including a tall narrow viewport', () => {
    const camera = new PerspectiveCamera(46, 1160 / 1348, 0.1, 500);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    const offset = perspectiveViewOffset(tallFrame, 1160, 1348);
    camera.setViewOffset(offset.fullWidth, offset.fullHeight, offset.x, offset.y, offset.width, offset.height);
    camera.updateMatrixWorld();
    const point = new Vector3(0, 0, 0).project(camera);
    expect((point.x + 1) * 1160 / 2).toBeCloseTo((tallFrame.left + tallFrame.right) / 2, 8);
    expect((1 - point.y) * 1348 / 2).toBeCloseTo((tallFrame.top + tallFrame.bottom) / 2, 8);
  });

  it('rejects collapsed frames instead of producing a deceptive fit', () => {
    expect(() => fitPerspectiveDistance(2, { left: 10, top: 10, right: 10, bottom: 100 }, 500, 500, 46)).toThrow('positive area');
  });
});

describe('elapsed-time camera damping', () => {
  it('matches the established factor at 60 Hz and compounds rather than depending on frame count', () => {
    const base = 0.055;
    const one = dampingFactorForDelta(base, 1 / 60);
    const two = dampingFactorForDelta(base, 2 / 60);
    expect(one).toBeCloseTo(base, 12);
    expect(two).toBeCloseTo(1 - (1 - base) ** 2, 12);
    expect(dampingFactorForDelta(base, 0)).toBe(0);
    expect(() => dampingFactorForDelta(base, -1)).toThrow();
  });
});
