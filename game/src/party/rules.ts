import { MODES, PARTY, type ModeId } from '../data/config';

/** A random number in [0, 1) from the platform's secure generator. */
export function secureRandom(): number {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] / 0x100000000;
}

/** Players one match of this mode holds, bots included. */
export function capacity(mode: ModeId): number {
  return MODES[mode].maxPlayers;
}

export function hasTeams(mode: ModeId): boolean {
  return MODES[mode].teamSize > 1;
}

/** Team letters run A, B, C and on. Duo has five teams, so E is in use too. */
export function teamLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

/** The team a lobby slot belongs to, or null in a mode without teams. */
export function teamOfSlot(mode: ModeId, slot: number): string | null {
  if (!hasTeams(mode)) return null;
  return teamLabel(Math.floor(slot / MODES[mode].teamSize));
}

/** Solo is offline, so it has no party. */
export function partyAllowed(mode: ModeId): boolean {
  return !MODES[mode].offline;
}

/** 'full' when a party of this size cannot enter the mode, otherwise null. */
export function partyBlock(mode: ModeId, partySize: number): 'full' | null {
  return partySize > PARTY.maxSize || partySize > capacity(mode) ? 'full' : null;
}

/** Fisher-Yates shuffle. The input is not changed. */
export function shuffle<T>(items: readonly T[], random: () => number = secureRandom): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}
