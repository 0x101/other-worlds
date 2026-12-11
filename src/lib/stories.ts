import type { GaiaObserver } from './gaia';
import type { ViewName } from '../types';

export const END_OF_CONSTELLATIONS = 'end-of-constellations' as const;
export const YOU_ARE_HERE = 'you-are-here' as const;
export const A_WORLD_AROUND_ANOTHER_STAR = 'a-world-around-another-star' as const;
export const THE_MOVING_SKY = 'the-moving-sky' as const;
export const LOOKING_BACK = 'looking-back' as const;
export const STORY_NAMES = [YOU_ARE_HERE, LOOKING_BACK, THE_MOVING_SKY, A_WORLD_AROUND_ANOTHER_STAR, END_OF_CONSTELLATIONS] as const;
export type StoryName = typeof STORY_NAMES[number];
export type StoryStep = 1 | 2 | 3 | 4 | 5;
export type StoryPlace = Extract<ViewName, 'earth' | 'solar' | 'neighbourhood' | 'system' | 'planet' | 'lookback'>;

export interface StoryMoment {
  step: StoryStep;
  view: StoryPlace;
  observer: GaiaObserver;
  gaiaYearOffset?: number;
  planetName?: string;
  shortLabel: string;
  placeLabel: string;
  title: readonly [string, string];
  body: string;
  action: string;
  evidence: string;
}

export interface StoryDefinition {
  name: StoryName;
  title: string;
  description: string;
  action: string;
  moments: readonly StoryMoment[];
}

const GAIA_THREAD_EVIDENCE = 'Real retained Gaia sources · derived scene geometry · imagined connecting thread';

export const STORIES: Record<StoryName, StoryDefinition> = {
  [YOU_ARE_HERE]: {
    name: YOU_ARE_HERE,
    title: 'You Are Here',
    description: 'Begin on Earth, cross our Solar System and Gaia neighbourhood, reach TRAPPIST-1, then turn toward home.',
    action: 'Begin the five-moment story',
    moments: [
      {
        step: 1,
        view: 'earth',
        observer: 'sun',
        shortLabel: 'Earth',
        placeLabel: 'Earth / local portrait',
        title: ['You are', 'here.'],
        body: 'One rocky world around one ordinary star. This NASA Blue Marble composite is not a live cloud view; the enlarged local portrait makes home the beginning, not a footnote.',
        action: 'See our Solar System',
        evidence: 'NASA Blue Marble composite · enlarged local portrait · not a live cloud view',
      },
      {
        step: 2,
        view: 'solar',
        observer: 'sun',
        shortLabel: 'Solar System',
        placeLabel: 'Sun / selected UTC epoch',
        title: ['One star.', 'Eight worlds.'],
        body: 'Eight planet centres derived for one explicit UTC instant. Enlarged bodies; logarithmic distances. No live, light-time- or aberration-corrected sky.',
        action: 'Travel to nearby suns',
        evidence: 'Derived selected-epoch geometry · enlarged bodies · logarithmic distances',
      },
      {
        step: 3,
        view: 'neighbourhood',
        observer: 'sun',
        shortLabel: 'Nearby suns',
        placeLabel: 'Sun / Gaia DR3 neighbourhood',
        title: ['Our star', 'among others.'],
        body: '384 retained Gaia DR3 sources give home a measurable neighbourhood. Larger lights mark 96 independent NASA exoplanet hosts, not a Gaia crossmatch. Display distances are compressed; this bounded sample is not a complete census.',
        action: 'Approach TRAPPIST-1',
        evidence: 'Measured Gaia astrometry · derived display geometry · independent NASA hosts',
      },
      {
        step: 4,
        view: 'system',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'TRAPPIST-1',
        placeLabel: 'TRAPPIST-1 / NASA archive system',
        title: ['Another sun.', 'Seven worlds.'],
        body: 'TRAPPIST-1 e is our selected destination among seven catalogued worlds. Archive orbit fields shape the display; radii are compressed and phases illustrative. The same journey carries us here—there is no separate viewer.',
        action: 'Look back toward home',
        evidence: 'NASA archive orbit fields · compressed radii · illustrative phases',
      },
      {
        step: 5,
        view: 'lookback',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'Looking home',
        placeLabel: 'TRAPPIST-1 / facing the Sun',
        title: ['Home is', 'a direction.'],
        body: 'The archive geometry reverses the host direction to find the Sun. Earth remains unresolved. Distance is compressed and this is a schematic look-back, not an observed view from another world.',
        action: 'Return to Earth',
        evidence: 'Archive direction and distance · compressed schematic · not an observed view',
      },
    ],
  },
  [THE_MOVING_SKY]: {
    name: THE_MOVING_SKY,
    title: 'The Moving Sky',
    description: 'Travel from 10,000 years before Gaia’s reference epoch to J2016.0, then 10,000 years beyond it. Real retained proper motions; one bounded model.',
    action: 'Begin the three-moment time journey',
    moments: [
      {
        step: 1,
        view: 'neighbourhood',
        observer: 'sun',
        gaiaYearOffset: -10000,
        shortLabel: '10,000 years ago',
        placeLabel: 'Sun / Gaia DR3 selected time',
        title: ['Before now.', 'A different sky.'],
        body: 'At J2016.0 − 10,000 Julian years, directions are derived from each retained source’s measured position and proper motion. Constant Cartesian transverse motion, zero radial velocity by assumption; fixed display radii still represent published J2016.0 distances, not a reconstructed ancient sky.',
        action: 'Return to the reference epoch',
        evidence: 'Measured J2016.0 astrometry · derived selected-time directions · fixed reference-distance display',
      },
      {
        step: 2,
        view: 'neighbourhood',
        observer: 'sun',
        gaiaYearOffset: 0,
        shortLabel: 'Reference epoch',
        placeLabel: 'Sun / Gaia DR3 J2016.0',
        title: ['One epoch.', 'Our reference.'],
        body: 'J2016.0 / TCB is the catalogue’s reference epoch, not today’s live sky. These 384 retained sources form a bounded, quality-selected neighbourhood. Published geometric distance medians and intervals belong to this epoch; 96 NASA host lights remain an independent overlay.',
        action: 'Travel 10,000 years forward',
        evidence: 'Measured J2016.0 astrometry · derived selected-time directions · fixed reference-distance display',
      },
      {
        step: 3,
        view: 'neighbourhood',
        observer: 'sun',
        gaiaYearOffset: 10000,
        shortLabel: '10,000 years ahead',
        placeLabel: 'Sun / Gaia DR3 selected time',
        title: ['The same stars.', 'New directions.'],
        body: 'At J2016.0 + 10,000 Julian years, the model changes directions, not the fixed logarithmic display radii. No radial-velocity measurement is invented, no selected-time distance interval is claimed, and this is not an observed future sky.',
        action: 'Return to Earth',
        evidence: 'Measured J2016.0 astrometry · derived selected-time directions · fixed reference-distance display',
      },
    ],
  },
  [A_WORLD_AROUND_ANOTHER_STAR]: {
    name: A_WORLD_AROUND_ANOTHER_STAR,
    title: 'A World Around Another Star',
    description: 'Enter TRAPPIST-1’s seven-world system, approach TRAPPIST-1 e’s evidence-bound portrait, then turn toward our own unresolved home.',
    action: 'Begin the three-moment encounter',
    moments: [
      {
        step: 1,
        view: 'system',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'Seven worlds',
        placeLabel: 'TRAPPIST-1 / NASA archive system',
        title: ['Seven worlds.', 'One other sun.'],
        body: 'TRAPPIST-1 is one star with seven catalogued worlds; TRAPPIST-1 e is our selected destination. NASA archive orbit fields shape the display, while radii are compressed and orbital phases illustrative. This is a real catalogue system, not an observed flyby.',
        action: 'Approach TRAPPIST-1 e',
        evidence: 'NASA archive system and orbit fields · compressed radii · illustrative phases',
      },
      {
        step: 2,
        view: 'planet',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'World portrait',
        placeLabel: 'TRAPPIST-1 e / evidence and portrait',
        title: ['Known in part.', 'Imagined with care.'],
        body: 'The archive supplies this world’s radius, equilibrium temperature, and orbital period; the field guide keeps measured and derived evidence beside the portrait. Terrain, clouds, atmosphere, and illumination are deterministic artwork—not an observed surface.',
        action: 'Turn toward home',
        evidence: 'NASA archive values · derived explanations · imagined deterministic portrait',
      },
      {
        step: 3,
        view: 'lookback',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'Our home star',
        placeLabel: 'TRAPPIST-1 / facing the Sun',
        title: ['Our Sun.', 'One distant light.'],
        body: 'The archive direction reverses toward the Sun; Earth remains unresolved. Distance is compressed and this geometric look-back is schematic—not an observed sky from TRAPPIST-1 e or its surface.',
        action: 'Return to Earth',
        evidence: 'Archive direction and distance · compressed schematic · not an observed view',
      },
    ],
  },
  [LOOKING_BACK]: {
    name: LOOKING_BACK,
    title: 'Looking Back',
    description: 'Leave Earth for two distant viewpoints. At Barnard’s Star and TRAPPIST-1, home becomes a direction—not an observed alien sky.',
    action: 'Begin the three-moment return',
    moments: [
      {
        step: 1,
        view: 'earth',
        observer: 'sun',
        shortLabel: 'Earth',
        placeLabel: 'Earth / local portrait',
        title: ['Begin with', 'a world called home.'],
        body: 'Start with the world we can still see as a world. This NASA Blue Marble composite is an enlarged local portrait, not a live cloud view. From here, the story seeks two distant viewpoints and one direction home.',
        action: 'Look back from Barnard’s Star',
        evidence: 'NASA Blue Marble composite · enlarged local portrait · not a live cloud view',
      },
      {
        step: 2,
        view: 'neighbourhood',
        observer: 'barnard',
        shortLabel: 'From Barnard’s Star',
        placeLabel: 'Derived observer / Barnard’s Star',
        title: ['From Barnard,', 'find our Sun.'],
        body: 'A derived observer at Barnard’s Star changes the geometry, not the catalogue. Its selected-time vector is subtracted from every other retained Gaia source; the Sun sits at the exact negative observer vector. Earth is not separately resolved. This is not an observed sky or observer-surface view.',
        action: 'Look back from TRAPPIST-1',
        evidence: 'Measured Gaia astrometry · derived observer-relative geometry · no observed-sky claim',
      },
      {
        step: 3,
        view: 'lookback',
        observer: 'sun',
        planetName: 'TRAPPIST-1 e',
        shortLabel: 'From TRAPPIST-1',
        placeLabel: 'TRAPPIST-1 / facing the Sun',
        title: ['One Sun.', 'One distant home.'],
        body: 'The preserved archive direction reverses toward the Sun, and the published Earth–system distance gives the scale of the separation. Earth remains unresolved; the display distance is compressed. This schematic look-back is not an observed sky from TRAPPIST-1 e or its surface.',
        action: 'Return to Earth',
        evidence: 'Archive direction and distance · compressed schematic · not an observed view',
      },
    ],
  },
  [END_OF_CONSTELLATIONS]: {
    name: END_OF_CONSTELLATIONS,
    title: 'The End of Constellations',
    description: 'Begin at the Sun, shift to Barnard’s Star, and look home again. The six retained stars are real; only their connecting thread is imagined.',
    action: 'Begin the three-moment story',
    moments: [
      {
        step: 1,
        view: 'neighbourhood',
        observer: 'sun',
        shortLabel: 'From the Sun',
        placeLabel: 'Sun observer',
        title: ['A pattern', 'made from home.'],
        body: 'A faint thread joins six retained Gaia DR3 sources. Their identities and positions are measured or derived; only the connecting lines are imagined. This is not an IAU constellation, official stick figure, or physical association.',
        action: 'Shift to Barnard’s Star',
        evidence: GAIA_THREAD_EVIDENCE,
      },
      {
        step: 2,
        view: 'neighbourhood',
        observer: 'barnard',
        shortLabel: 'From Barnard’s Star',
        placeLabel: 'Derived observer / Barnard’s Star',
        title: ['Same stars.', 'The pattern dissolves.'],
        body: 'The observer changes; the catalogue does not. Barnard’s selected-time vector is subtracted from every other retained source, deriving new directions and model-relative distances. The Sun becomes home in the distance, and the independent NASA host lights are hidden.',
        action: 'Look back from the Sun',
        evidence: GAIA_THREAD_EVIDENCE,
      },
      {
        step: 3,
        view: 'neighbourhood',
        observer: 'sun',
        shortLabel: 'Home again',
        placeLabel: 'Sun observer',
        title: ['The lines', 'were never fixed.'],
        body: 'Back at the Sun, the same guide returns. The IAU defines constellation areas, not official stick figures: our thread was always a viewpoint, not an object in space. The bounded sample remains incomplete, and no observed sky from another world is claimed.',
        action: 'Return to Earth',
        evidence: GAIA_THREAD_EVIDENCE,
      },
    ],
  },
};

export function normalizeStoryName(value: string | null): StoryName | null {
  return STORY_NAMES.find((name) => name === value) ?? null;
}

export function storyDefinition(name: StoryName): StoryDefinition {
  return STORIES[name];
}

export function storyMoment(name: StoryName, step: StoryStep): StoryMoment {
  return STORIES[name].moments[step - 1];
}

export function normalizeStoryStep(name: StoryName, value: string | null): StoryStep | null {
  if (value === null) return 1;
  if (!/^[1-5]$/.test(value)) return null;
  const step = Number(value) as StoryStep;
  return step <= STORIES[name].moments.length ? step : null;
}

export function storyObserver(name: StoryName, step: StoryStep): GaiaObserver {
  return storyMoment(name, step).observer;
}
