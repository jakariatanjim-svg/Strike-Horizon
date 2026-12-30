import type { ModeId } from '../data/config';
import { capacity, partyAllowed, partyBlock, shuffle } from './rules';

export interface Member {
  id: string;
  name: string;
  /** Lobby slot, from 0 up to the mode's capacity. */
  slot: number;
}

export interface PartyState {
  code: string;
  mode: ModeId;
  /** Join order. The first member is the host. */
  members: Member[];
  started: boolean;
  /** Set by start: one entry per slot, a player id or null for a bot. */
  lineup: (string | null)[] | null;
}

export type PartyError = 'full' | 'started' | 'duplicate' | 'solo' | 'unknown-member' | 'same-member';
export type Outcome = { ok: true; state: PartyState } | { ok: false; error: PartyError };

const fail = (error: PartyError): Outcome => ({ ok: false, error });

export function createParty(code: string, mode: ModeId, host: { id: string; name: string }): PartyState {
  return { code, mode, members: [{ id: host.id, name: host.name, slot: 0 }], started: false, lineup: null };
}

/** The host is always the first member in join order. */
export function hostId(state: PartyState): string | undefined {
  return state.members[0]?.id;
}

export function join(state: PartyState, id: string, name: string): Outcome {
  if (state.started) return fail('started');
  if (state.members.some((member) => member.id === id)) return fail('duplicate');
  if (partyBlock(state.mode, state.members.length + 1)) return fail('full');

  const taken = new Set(state.members.map((member) => member.slot));
  let slot = 0;
  while (taken.has(slot) && slot < capacity(state.mode)) slot += 1;
  if (slot >= capacity(state.mode)) return fail('full');

  return { ok: true, state: { ...state, members: [...state.members, { id, name, slot }] } };
}

/**
 * Removes a member. When the host leaves, the next member in join order becomes
 * host without any prompt, because the order of the list already says who it is.
 */
export function leave(state: PartyState, id: string): PartyState {
  const lineup = state.lineup?.map((entry) => (entry === id ? null : entry)) ?? null;
  return { ...state, members: state.members.filter((member) => member.id !== id), lineup };
}

/** Changes the mode before the match starts. Slots are packed again in join order. */
export function changeMode(state: PartyState, mode: ModeId): Outcome {
  if (state.started) return fail('started');
  if (!partyAllowed(mode)) return fail('solo');
  if (partyBlock(mode, state.members.length)) return fail('full');
  const members = state.members.map((member, slot) => ({ ...member, slot }));
  return { ok: true, state: { ...state, mode, members } };
}

/** Swaps the places of two members. Used after both players accept a place switch. */
export function swapSlots(state: PartyState, first: string, second: string): Outcome {
  if (state.started) return fail('started');
  if (first === second) return fail('same-member');
  const a = state.members.find((member) => member.id === first);
  const b = state.members.find((member) => member.id === second);
  if (!a || !b) return fail('unknown-member');
  const members = state.members.map((member) => {
    if (member.id === first) return { ...member, slot: b.slot };
    if (member.id === second) return { ...member, slot: a.slot };
    return member;
  });
  return { ok: true, state: { ...state, members } };
}

/**
 * Starts the match. Every slot gets a random unit: a player or a bot. Party
 * members stay in the same lobby, but their teams are random.
 */
export function start(state: PartyState, random?: () => number): Outcome {
  if (state.started) return fail('started');
  const bots = capacity(state.mode) - state.members.length;
  const units: (string | null)[] = [...state.members.map((member) => member.id), ...Array<null>(bots).fill(null)];
  const lineup = shuffle(units, random);
  return { ok: true, state: { ...state, started: true, lineup } };
}

/** Which slots a member sees for each bot and player, in slot order. */
export function slotList(state: PartyState): (Member | null)[] {
  const list: (Member | null)[] = Array.from({ length: capacity(state.mode) }, () => null);
  state.members.forEach((member) => {
    list[member.slot] = member;
  });
  return list;
}
