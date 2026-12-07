import type { GaiaObserver } from './gaia';

export const END_OF_CONSTELLATIONS = 'end-of-constellations' as const;
export type StoryName = typeof END_OF_CONSTELLATIONS;
export type StoryStep = 1 | 2 | 3;

export interface StoryMoment {
  step: StoryStep;
  observer: GaiaObserver;
  shortLabel: string;
  title: readonly [string, string];
  body: string;
  action: string;
}

export const END_OF_CONSTELLATIONS_MOMENTS: readonly StoryMoment[] = [
  {
    step: 1,
    observer: 'sun',
    shortLabel: 'From the Sun',
    title: ['A pattern', 'made from home.'],
    body: 'A faint thread joins six retained Gaia DR3 sources. Their identities and positions are measured or derived; only the connecting lines are imagined. This is not an IAU constellation, official stick figure, or physical association.',
    action: 'Shift to Barnard’s Star',
  },
  {
    step: 2,
    observer: 'barnard',
    shortLabel: 'From Barnard’s Star',
    title: ['Same stars.', 'The pattern dissolves.'],
    body: 'The observer changes; the catalogue does not. Barnard’s selected-time vector is subtracted from every other retained source, deriving new directions and model-relative distances. The Sun becomes home in the distance, and the independent NASA host lights are hidden.',
    action: 'Look back from the Sun',
  },
  {
    step: 3,
    observer: 'sun',
    shortLabel: 'Home again',
    title: ['The lines', 'were never fixed.'],
    body: 'Back at the Sun, the same guide returns. The IAU defines constellation areas, not official stick figures: our thread was always a viewpoint, not an object in space. The bounded sample remains incomplete, and no observed sky from another world is claimed.',
    action: 'Return to Earth',
  },
];

export function storyMoment(step: StoryStep): StoryMoment {
  return END_OF_CONSTELLATIONS_MOMENTS[step - 1];
}

export function normalizeStoryStep(value: string | null): StoryStep | null {
  if (value === null) return 1;
  if (value === '1' || value === '2' || value === '3') return Number(value) as StoryStep;
  return null;
}

export function storyObserver(step: StoryStep): GaiaObserver {
  return storyMoment(step).observer;
}
