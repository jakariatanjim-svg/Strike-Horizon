/**
 * Estimated TAKA prices for every gun. These are placeholders for balance,
 * chosen by rough class and tier, and they will be tuned later.
 *
 * Buying is only for primary and secondary guns. Selling at the merchant pays
 * half the price, rounded down.
 */

export const SELL_RATIO = 0.5;

export const GUN_PRICES: Readonly<Record<string, number>> = {
  // Assault rifles
  ak47: 2400,
  an94: 2600,
  aug: 2800,
  famas: 2500,
  g36: 2300,
  groza: 2700,
  kingfisher: 2200,
  m4a1: 2800,
  parafal: 2900,
  plasma: 3200,
  scar: 3000,
  xm8: 2600,
  // Sub-machine guns
  bizon: 1600,
  cg15: 1800,
  mac10: 1200,
  mp40: 1300,
  mp5: 1700,
  p90: 2000,
  thompson: 1900,
  ump: 1800,
  vector: 1900,
  vss: 2100,
  // Shotguns
  m1014: 2000,
  m1887: 1700,
  m590: 1600,
  'mag-7': 1800,
  spas12: 2100,
  trogon: 1500,
  // Sniper rifles
  awm: 4500,
  kar98k: 2000,
  m24: 3500,
  m82b: 5000,
  vsk94: 3200,
  // Marksman rifles
  ac80: 2600,
  m14: 2400,
  sks: 1900,
  svd: 3000,
  woodpecker: 2800,
  // Light machine guns
  kord: 3000,
  m249: 3800,
  m60: 3400,
  // Pistols
  'desert-eagle': 900,
  g18: 600,
  m1873: 700,
  m1917: 800,
  m500: 1000,
  'mini-uzi': 800,
  usp: 300,
  'usp-2': 400,
  // Melee
  fist: 50,
  'frying-pan': 150,
  machete: 300,
  'baseball-bat': 200,
  katana: 500,
  sickle: 250,
  knife: 100,
};

/** The TAKA the merchant pays for one gun. Unknown ids pay nothing. */
export function sellValue(gunId: string): number {
  const price = GUN_PRICES[gunId];
  return price === undefined ? 0 : Math.floor(price * SELL_RATIO);
}
