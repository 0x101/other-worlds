export const NARRATIVE_REST_DELAY_MS = 480;

interface NarrativeRestInput {
  elapsedMs: number;
  activePointers: number;
  controlsChanging: boolean;
  reducedMotion: boolean;
}

/**
 * Narrative stays compact throughout contact and camera damping. Wheel input
 * has no contact end, so a short quiet interval and settled controls mark rest.
 * Reduced motion removes the delay once the explicit interaction has ended.
 */
export function narrativeShouldRest({ elapsedMs, activePointers, controlsChanging, reducedMotion }: NarrativeRestInput): boolean {
  if (activePointers > 0 || elapsedMs < 0) return false;
  if (reducedMotion) return !controlsChanging;
  return elapsedMs >= NARRATIVE_REST_DELAY_MS && !controlsChanging;
}
