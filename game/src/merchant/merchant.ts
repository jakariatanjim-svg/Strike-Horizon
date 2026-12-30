import { findGun } from '../data/guns';
import { GUN_PRICES, sellValue } from '../data/prices';
import { addTaka, spendTaka, type SaveData } from '../save/format';

/**
 * Merchant rules as pure save updates.
 *
 * - Buying: only primary and secondary big guns, paid in TAKA.
 * - Settling a match: every looted gun is sold to the merchant, except that a
 *   pistol or a melee weapon may be kept in the stash for a later match.
 *   Big guns cannot be kept.
 */

export type MerchantError = 'not-sold' | 'unknown-gun' | 'slots-full' | 'not-in-loot';

export class MerchantRefusal extends Error {
  constructor(readonly reason: MerchantError) {
    super(`Merchant refused: ${reason}`);
  }
}

/** Returns a new save with the gun bought into the first empty big-gun slot. */
export function buyGun(data: SaveData, gunId: string): SaveData {
  const gun = findGun(gunId);
  if (!gun) throw new MerchantRefusal('unknown-gun');
  if (gun.slot !== 'big') throw new MerchantRefusal('not-sold');

  const price = GUN_PRICES[gunId];
  if (price === undefined) throw new MerchantRefusal('unknown-gun');

  const { loadout } = data;
  let target: 'primary' | 'secondary';
  if (loadout.primary === null) target = 'primary';
  else if (loadout.secondary === null) target = 'secondary';
  else throw new MerchantRefusal('slots-full');

  const paid = spendTaka(data, price);
  return { ...paid, loadout: { ...paid.loadout, [target]: gunId } };
}

/**
 * Settles a finished match. `loot` is what the player picked up. `keep` is the
 * subset to keep in the stash. Everything else in `loot` is sold.
 */
export function settleMatchLoot(data: SaveData, loot: readonly string[], keep: readonly string[]): SaveData {
  for (const id of keep) {
    const gun = findGun(id);
    if (!gun) throw new MerchantRefusal('unknown-gun');
    if (gun.slot === 'big') throw new MerchantRefusal('not-sold');
    if (!loot.includes(id)) throw new MerchantRefusal('not-in-loot');
  }

  let total = 0;
  for (const id of loot) {
    if (!findGun(id)) throw new MerchantRefusal('unknown-gun');
    if (keep.includes(id)) continue;
    total += sellValue(id);
  }

  const kept = { ...data, stash: [...data.stash, ...keep] };
  return addTaka(kept, total);
}
