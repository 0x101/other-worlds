import { describe, expect, it } from 'vitest';
import { NARRATIVE_REST_DELAY_MS, narrativeShouldRest } from './narrative-rest';

describe('narrative rest after direct manipulation', () => {
  it('stays compact throughout a held touch or pointer, even beyond the quiet delay', () => {
    expect(narrativeShouldRest({ elapsedMs: NARRATIVE_REST_DELAY_MS * 3, activePointers: 2, controlsChanging: false, reducedMotion: false })).toBe(false);
  });

  it('allows a short quiet interval after wheel input ends', () => {
    expect(narrativeShouldRest({ elapsedMs: NARRATIVE_REST_DELAY_MS - 1, activePointers: 0, controlsChanging: false, reducedMotion: false })).toBe(false);
    expect(narrativeShouldRest({ elapsedMs: NARRATIVE_REST_DELAY_MS, activePointers: 0, controlsChanging: false, reducedMotion: false })).toBe(true);
  });

  it('waits for camera damping instead of restoring over a moving scene', () => {
    expect(narrativeShouldRest({ elapsedMs: NARRATIVE_REST_DELAY_MS * 2, activePointers: 0, controlsChanging: true, reducedMotion: false })).toBe(false);
  });

  it('restores immediately after an ended reduced-motion interaction with no transition', () => {
    expect(narrativeShouldRest({ elapsedMs: 0, activePointers: 0, controlsChanging: false, reducedMotion: true })).toBe(true);
    expect(narrativeShouldRest({ elapsedMs: 0, activePointers: 0, controlsChanging: true, reducedMotion: true })).toBe(false);
  });

  it('fails closed for an invalid backwards clock delta', () => {
    expect(narrativeShouldRest({ elapsedMs: -1, activePointers: 0, controlsChanging: false, reducedMotion: true })).toBe(false);
  });
});
