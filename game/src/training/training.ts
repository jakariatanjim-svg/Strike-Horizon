import type { GroundPoint } from '../match/match';

/**
 * Training range: fixed target dummies, no match clock, no loot, no merchant
 * and no save writes. A hit on a dummy takes it down, and it stands back up
 * after a short delay on the simulation clock.
 */

/** TEMP: how long a dummy stays down, in simulation seconds. */
export const DUMMY_RESPAWN_TEMP_SECONDS = 3;

export interface Dummy {
  id: number;
  position: GroundPoint;
  up: boolean;
  standAtSeconds: number | null;
}

export interface TrainingState {
  elapsedSeconds: number;
  hits: number;
  dummies: Dummy[];
}

const RANGE_POSITIONS: readonly GroundPoint[] = [
  { x: -6, z: -10 },
  { x: 0, z: -10 },
  { x: 6, z: -10 },
  { x: -3, z: -16 },
  { x: 3, z: -16 },
];

export function createTraining(): TrainingState {
  return {
    elapsedSeconds: 0,
    hits: 0,
    dummies: RANGE_POSITIONS.map((position, id) => ({ id, position, up: true, standAtSeconds: null })),
  };
}

/** Knocks a dummy down. Returns false when it is already down or the id is unknown. */
export function hitDummy(state: TrainingState, id: number): boolean {
  const dummy = state.dummies.find((entry) => entry.id === id);
  if (!dummy || !dummy.up) return false;
  dummy.up = false;
  dummy.standAtSeconds = state.elapsedSeconds + DUMMY_RESPAWN_TEMP_SECONDS;
  state.hits += 1;
  return true;
}

export function updateTraining(state: TrainingState, stepSeconds: number): void {
  if (stepSeconds <= 0) return;
  state.elapsedSeconds += stepSeconds;
  for (const dummy of state.dummies) {
    if (!dummy.up && dummy.standAtSeconds !== null && state.elapsedSeconds >= dummy.standAtSeconds) {
      dummy.up = true;
      dummy.standAtSeconds = null;
    }
  }
}
