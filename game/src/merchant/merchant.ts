import { findGun } from '../data/guns';
import { spendTaka, type SaveData } from '../save/format';

/**
 * Merchant purchases as pure save updates. Only the two big-gun slots can be
 * bought, with TAKA. Pistols and knives are never sold here.
 *
 * Prices are not settled yet, so MERCHANT_PRICES is empty on purpose: until a
 * price is added for a gun, buying it is refused.
 */

/** TEMP: gun id to TAKA price. Empty until the prices are confirmed. */
export const MERCHANT_PRICES: Readonly<Record<string, number>> = {};

export type MerchantError = 'not-sold' | 'no-price' | 'slots-full' | 'unknown-gun';

export class MerchantRefusal extends Error {
  constructor(readonly reason: MerchantError) {
    super(`Merchant refused the purchase: ${reason}`);
  }
}

/** Returns a new save with the gun bought into the first empty big-gun slot. */
export function buyGun(data: SaveData, gunId: string): SaveData {
  const gun = findGun(gunId);
  if (!gun) throw new MerchantRefusal('unknown-gun');
  if (gun.slot !== 'big') throw new MerchantRefusal('not-sold');

  const price = MERCHANT_PRICES[gunId];
  if (price === undefined) throw new MerchantRefusal('no-price');

  const { loadout } = data;
  let target: 'primary' | 'secondary';
  if (loadout.primary === null) target = 'primary';
  else if (loadout.secondary === null) target = 'secondary';
  else throw new MerchantRefusal('slots-full');

  const paid = spendTaka(data, price);
  return { ...paid, loadout: { ...paid.loadout, [target]: gunId } };
}
