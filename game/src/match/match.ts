import { MATCH_TEMP, MODES, RESPAWN, type ModeId } from '../data/config';
import { capacity, hasTeams, teamOfSlot } from '../party/rules';

/**
 * The match flow core. It owns plain simulation state only: no rendering and
 * no transport, so the same state can run offline or under a host later.
 * The caller steps it with the fixed step from the game loop.
 */

export type MatchPhase = 'running' | 'ended';

export interface GroundPoint {
  x: number;
  z: number;
}

export interface MatchParticipant {
  /** Lobby slot this participant entered the match in. */
  slot: number;
  /** Player id, or null for a bot filling an empty slot. */
  playerId: string | null;
  isBot: boolean;
  /** Team letter from the lobby slot, or null in a mode without teams. */
  team: string | null;
  /** Current position. Plain state; meshes copy it when they draw. */
  position: GroundPoint;
  /** Where this participant comes back after death. */
  spawn: GroundPoint;
  alive: boolean;
  /** Simulation time of the scheduled respawn, or null when none is booked. */
  respawnAtSeconds: number | null;
}

export interface MatchState {
  mode: ModeId;
  phase: MatchPhase;
  /** Seconds of simulation time played so far. */
  elapsedSeconds: number;
  /** TEMP: the match length from config, until the owner confirms it. */
  durationSeconds: number;
  participants: MatchParticipant[];
}

/**
 * Placeholder spawn positions until the map exists. Teams get one area each,
 * with members side by side; a mode without teams spreads players on a ring.
 * Only the assignment rule is real here, the coordinates are not a map claim.
 */
function spawnFor(mode: ModeId, slot: number): GroundPoint {
  if (hasTeams(mode)) {
    const teamSize = MODES[mode].teamSize;
    const teamIndex = Math.floor(slot / teamSize);
    const teamCount = capacity(mode) / teamSize;
    const withinTeam = slot % teamSize;
    return {
      x: (teamIndex - (teamCount - 1) / 2) * 6 + (withinTeam - (teamSize - 1) / 2) * 1.2,
      z: 0,
    };
  }
  const angle = (slot / capacity(mode)) * Math.PI * 2 - Math.PI / 2;
  return { x: Math.cos(angle) * 9, z: Math.sin(angle) * 9 };
}

/**
 * Starts a match from a party lineup: one entry per slot, a player id or
 * null for a bot. Team comes from the slot, exactly as the lobby shows it.
 */
export function createMatch(mode: ModeId, lineup: readonly (string | null)[]): MatchState {
  if (lineup.length !== capacity(mode)) {
    throw new Error(`Lineup has ${lineup.length} slots, but ${mode} holds ${capacity(mode)}`);
  }
  const participants = lineup.map((playerId, slot) => {
    const spawn = spawnFor(mode, slot);
    return {
      slot,
      playerId,
      isBot: playerId === null,
      team: teamOfSlot(mode, slot),
      position: { ...spawn },
      spawn,
      alive: true,
      respawnAtSeconds: null,
    };
  });
  return {
    mode,
    phase: 'running',
    elapsedSeconds: 0,
    durationSeconds: MATCH_TEMP.durationSeconds,
    participants,
  };
}

/** Seconds left in the match, never below zero. */
export function timeLeft(state: MatchState): number {
  return Math.max(0, state.durationSeconds - state.elapsedSeconds);
}

/**
 * Marks a participant dead and books the respawn on the simulation clock.
 * Inside the last TEMP window from config no respawn is booked. Bots follow
 * the same rule for now; bot behaviour is a later step.
 */
export function killParticipant(state: MatchState, slot: number): boolean {
  if (state.phase !== 'running') return false;
  const participant = state.participants.find((entry) => entry.slot === slot);
  if (!participant || !participant.alive) return false;
  participant.alive = false;
  const canRespawn = timeLeft(state) > RESPAWN.lastSeconds;
  participant.respawnAtSeconds = canRespawn ? state.elapsedSeconds + RESPAWN.delaySeconds : null;
  return true;
}

/** Advances the match by one simulation step. Ending happens once. */
export function updateMatch(state: MatchState, stepSeconds: number): void {
  if (state.phase !== 'running' || stepSeconds <= 0) return;
  state.elapsedSeconds += stepSeconds;
  if (state.elapsedSeconds >= state.durationSeconds) {
    state.elapsedSeconds = state.durationSeconds;
    state.phase = 'ended';
    return;
  }
  for (const participant of state.participants) {
    const due = participant.respawnAtSeconds;
    if (!participant.alive && due !== null && state.elapsedSeconds >= due) {
      participant.alive = true;
      participant.respawnAtSeconds = null;
      participant.position = { ...participant.spawn };
    }
  }
}
