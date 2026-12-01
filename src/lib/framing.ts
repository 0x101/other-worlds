export interface FrameRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PerspectiveViewOffset {
  fullWidth: number;
  fullHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Fit a bounding sphere to a pixel-safe frame without changing the scene's scientific geometry. */
export function fitPerspectiveDistance(
  radius: number,
  frame: FrameRect,
  viewportWidth: number,
  viewportHeight: number,
  fovDegrees: number,
  fill = 0.86,
): number {
  const values = [radius, frame.left, frame.top, frame.right, frame.bottom, viewportWidth, viewportHeight, fovDegrees, fill];
  if (values.some((value) => !Number.isFinite(value)) || radius <= 0 || viewportWidth <= 0 || viewportHeight <= 0 || fovDegrees <= 0 || fovDegrees >= 180 || fill <= 0 || fill > 1) {
    throw new Error('Perspective fitting requires finite positive dimensions, a valid FOV, and a bounded fill.');
  }
  const frameWidth = frame.right - frame.left;
  const frameHeight = frame.bottom - frame.top;
  if (frameWidth <= 0 || frameHeight <= 0) throw new Error('The safe frame must have positive area.');
  const projectedRadius = Math.min(frameWidth, frameHeight) * fill / 2;
  const focalPixels = viewportHeight / (2 * Math.tan(fovDegrees * Math.PI / 360));
  return radius * Math.sqrt(1 + (focalPixels / projectedRadius) ** 2);
}

/** Shift the optical centre while OrbitControls continues to orbit the actual subject. */
export function perspectiveViewOffset(frame: FrameRect, viewportWidth: number, viewportHeight: number): PerspectiveViewOffset {
  if (![viewportWidth, viewportHeight].every((value) => Number.isFinite(value) && value > 0)) throw new Error('Viewport dimensions must be positive.');
  return {
    fullWidth: viewportWidth,
    fullHeight: viewportHeight,
    x: viewportWidth / 2 - (frame.left + frame.right) / 2,
    y: viewportHeight / 2 - (frame.top + frame.bottom) / 2,
    width: viewportWidth,
    height: viewportHeight,
  };
}

/** Convert a 60 Hz OrbitControls damping factor to an elapsed-time-equivalent factor. */
export function dampingFactorForDelta(baseFactor: number, elapsedSeconds: number): number {
  if (!Number.isFinite(baseFactor) || baseFactor < 0 || baseFactor >= 1 || !Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new Error('Damping requires a factor in [0, 1) and nonnegative finite elapsed time.');
  }
  if (elapsedSeconds === 0) return 0;
  return 1 - (1 - baseFactor) ** (elapsedSeconds * 60);
}
