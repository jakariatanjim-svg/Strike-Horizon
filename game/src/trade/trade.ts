import type { Friend } from '../friends/store';
import { addTaka, spendTaka, type SaveData } from '../save/format';

/**
 * Trade between two friends. Both sides name what they give (TAKA and stash
 * items). Any change resets both confirmations. The trade applies only when
 * both sides have confirmed the same offers, and then both saves change at once.
 * Trade has no time condition: only friendship is required.
 */

export interface TradeOffer {
  taka: number;
  /** Ids from the giver's stash. */
  items: string[];
}

export interface TradeSide {
  playerId: string;
  save: SaveData;
  offer: TradeOffer;
  confirmed: boolean;
}

export interface TradeState {
  a: TradeSide;
  b: TradeSide;
}

export type TradeError = 'not-friends' | 'same-player' | 'not-in-stash' | 'not-enough-taka' | 'not-in-trade';

export class TradeRefusal extends Error {
  constructor(readonly reason: TradeError) {
    super(`Trade refused: ${reason}`);
  }
}

const EMPTY_OFFER: TradeOffer = { taka: 0, items: [] };

export function startTrade(
  friends: readonly Friend[],
  a: { playerId: string; save: SaveData },
  b: { playerId: string; save: SaveData },
): TradeState {
  if (a.playerId === b.playerId) throw new TradeRefusal('same-player');
  if (!friends.some((friend) => friend.id === b.playerId)) throw new TradeRefusal('not-friends');
  return {
    a: { playerId: a.playerId, save: a.save, offer: EMPTY_OFFER, confirmed: false },
    b: { playerId: b.playerId, save: b.save, offer: EMPTY_OFFER, confirmed: false },
  };
}

/** Changes one side's offer. Both sides must confirm again afterwards. */
export function setOffer(state: TradeState, playerId: string, offer: TradeOffer): TradeState {
  const side = sideOf(state, playerId);
  const giver = side.save;
  if (offer.taka < 0 || !Number.isSafeInteger(offer.taka)) throw new TradeRefusal('not-enough-taka');
  if (offer.taka > giver.taka) throw new TradeRefusal('not-enough-taka');
  for (const item of offer.items) {
    if (!giver.stash.includes(item)) throw new TradeRefusal('not-in-stash');
  }
  const next: TradeSide = { ...side, offer: { taka: offer.taka, items: [...offer.items] }, confirmed: false };
  return withSide(state, playerId, next, { keepOtherConfirmed: false });
}

export function confirmTrade(state: TradeState, playerId: string): TradeState {
  const side = sideOf(state, playerId);
  return withSide(state, playerId, { ...side, confirmed: true }, { keepOtherConfirmed: true });
}

/** Applies the trade when both sides have confirmed. Returns both new saves. */
export function applyTrade(state: TradeState): { a: SaveData; b: SaveData } {
  if (!state.a.confirmed || !state.b.confirmed) throw new TradeRefusal('not-in-trade');
  const giveFromA = state.a.offer;
  const giveFromB = state.b.offer;
  const a = receive(giveOut(state.a.save, giveFromA), giveFromB);
  const b = receive(giveOut(state.b.save, giveFromB), giveFromA);
  return { a, b };
}

function giveOut(save: SaveData, offer: TradeOffer): SaveData {
  // Remove one copy per offered item, so duplicates are counted correctly.
  const stash = [...save.stash];
  for (const item of offer.items) {
    const index = stash.indexOf(item);
    if (index < 0) throw new TradeRefusal('not-in-stash');
    stash.splice(index, 1);
  }
  return spendTaka({ ...save, stash }, offer.taka);
}

function receive(save: SaveData, incoming: TradeOffer): SaveData {
  const withItems = { ...save, stash: [...save.stash, ...incoming.items] };
  return addTaka(withItems, incoming.taka);
}

function sideOf(state: TradeState, playerId: string): TradeSide {
  if (state.a.playerId === playerId) return state.a;
  if (state.b.playerId === playerId) return state.b;
  throw new TradeRefusal('not-in-trade');
}

function withSide(
  state: TradeState,
  playerId: string,
  side: TradeSide,
  options: { keepOtherConfirmed: boolean },
): TradeState {
  const other = state.a.playerId === playerId ? state.b : state.a;
  const nextOther = options.keepOtherConfirmed ? other : { ...other, confirmed: false };
  return state.a.playerId === playerId ? { a: side, b: nextOther } : { a: nextOther, b: side };
}
