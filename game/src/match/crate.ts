/**
 * Crate tier rolls. The percentages are TEMP and are not confirmed. The
 * contents of each tier are not decided yet, so a roll only returns a tier
 * index; nothing is given to the player and nothing is written to the save.
 */

/** TEMP: chance of each tier, in percent. Must add up to 100. */
export const CRATE_TIERS_TEMP: readonly number[] = [55, 25, 12, 6, 2];

/** Returns a tier index (0 is the most common) for a roll from 0 up to 1. */
export function rollCrateTier(random: () => number = Math.random): number {
  const total = CRATE_TIERS_TEMP.reduce((sum, weight) => sum + weight, 0);
  let target = random() * total;
  for (let tier = 0; tier < CRATE_TIERS_TEMP.length; tier += 1) {
    target -= CRATE_TIERS_TEMP[tier];
    if (target < 0) return tier;
  }
  return CRATE_TIERS_TEMP.length - 1;
}
