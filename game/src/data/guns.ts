/**
 * The 56 weapons. Names and categories are final. Model values are placeholders
 * for the look, and the combat stats below are TEMP baselines per category.
 */

export type Category =
  | 'assault'
  | 'smg'
  | 'shotgun'
  | 'sniper'
  | 'marksman'
  | 'lmg'
  | 'pistol'
  | 'melee';

/** big = primary or secondary slot. pistol and knife are separate slots. */
export type Slot = 'big' | 'pistol' | 'knife';

export type MagazineStyle = 'box' | 'curved' | 'drum' | 'tube' | 'none';

export type MeleeShape = 'blade' | 'bat' | 'pan' | 'fist';

export interface GunModel {
  /** Overall length in scene units. */
  length: number;
  /** Main body colour, as a hex number. */
  color: number;
  magazine: MagazineStyle;
  /** Only for melee weapons. */
  shape?: MeleeShape;
}

export interface GunDef {
  id: string;
  name: string;
  category: Category;
  slot: Slot;
  model: GunModel;
}

export const CATEGORY_LABEL: Readonly<Record<Category, string>> = {
  assault: 'Assault Rifle',
  smg: 'SMG',
  shotgun: 'Shotgun',
  sniper: 'Sniper',
  marksman: 'Marksman',
  lmg: 'Light Machine Gun',
  pistol: 'Pistol',
  melee: 'Melee',
};

export const CATEGORY_SLOT: Readonly<Record<Category, Slot>> = {
  assault: 'big',
  smg: 'big',
  shotgun: 'big',
  sniper: 'big',
  marksman: 'big',
  lmg: 'big',
  pistol: 'pistol',
  melee: 'knife',
};

/** TEMP combat baselines per category. Each gun inherits these until it gets its own numbers. */
export interface WeaponStats {
  damage: number;
  /** Shots (or swings) per minute. */
  fireRate: number;
  magazine: number;
  reloadSeconds: number;
  /** Radians of random spread per shot. */
  spread: number;
  /** Vertical kick per shot, in radians. */
  recoil: number;
  rangeMeters: number;
  pellets: number;
}

export const CATEGORY_STATS: Readonly<Record<Category, WeaponStats>> = {
  assault: { damage: 30, fireRate: 600, magazine: 30, reloadSeconds: 2.2, spread: 0.02, recoil: 0.04, rangeMeters: 60, pellets: 1 },
  smg: { damage: 22, fireRate: 800, magazine: 30, reloadSeconds: 1.9, spread: 0.03, recoil: 0.03, rangeMeters: 35, pellets: 1 },
  shotgun: { damage: 20, fireRate: 70, magazine: 6, reloadSeconds: 0.6, spread: 0.08, recoil: 0.1, rangeMeters: 20, pellets: 8 },
  sniper: { damage: 90, fireRate: 40, magazine: 5, reloadSeconds: 3.0, spread: 0.005, recoil: 0.12, rangeMeters: 150, pellets: 1 },
  marksman: { damage: 45, fireRate: 240, magazine: 20, reloadSeconds: 2.4, spread: 0.01, recoil: 0.06, rangeMeters: 100, pellets: 1 },
  lmg: { damage: 26, fireRate: 700, magazine: 100, reloadSeconds: 4.5, spread: 0.035, recoil: 0.05, rangeMeters: 80, pellets: 1 },
  pistol: { damage: 26, fireRate: 360, magazine: 12, reloadSeconds: 1.4, spread: 0.02, recoil: 0.02, rangeMeters: 30, pellets: 1 },
  melee: { damage: 35, fireRate: 90, magazine: Infinity, reloadSeconds: 0, spread: 0, recoil: 0, rangeMeters: 1.8, pellets: 1 },
};

/** name, category, model length, body colour, magazine style */
type Row = readonly [string, Category, number, number, MagazineStyle];

const ROWS: readonly Row[] = [
  // Assault Rifle (12)
  ['AK47', 'assault', 0.92, 0x6b5a3e, 'curved'],
  ['AN94', 'assault', 0.9, 0x3f4a3c, 'box'],
  ['AUG', 'assault', 0.85, 0x5b6b7a, 'box'],
  ['FAMAS', 'assault', 0.8, 0x2e3a2e, 'box'],
  ['G36', 'assault', 0.88, 0x4d5560, 'box'],
  ['Groza', 'assault', 0.84, 0x3a3530, 'curved'],
  ['Kingfisher', 'assault', 0.95, 0x6a5f4a, 'box'],
  ['M4A1', 'assault', 0.86, 0x2f3338, 'box'],
  ['Parafal', 'assault', 0.9, 0x58625a, 'box'],
  ['Plasma', 'assault', 0.87, 0x2c6e8f, 'box'],
  ['SCAR', 'assault', 0.9, 0x40464d, 'box'],
  ['XM8', 'assault', 0.82, 0x5c6670, 'box'],
  // SMG (10)
  ['Bizon', 'smg', 0.66, 0x4a4f55, 'drum'],
  ['CG15', 'smg', 0.6, 0x3b4a3f, 'box'],
  ['MAC10', 'smg', 0.42, 0x2c2f33, 'box'],
  ['MP40', 'smg', 0.62, 0x5a4d3a, 'box'],
  ['MP5', 'smg', 0.66, 0x44484e, 'box'],
  ['P90', 'smg', 0.56, 0x6a6f74, 'box'],
  ['Thompson', 'smg', 0.72, 0x5f4b33, 'drum'],
  ['UMP', 'smg', 0.6, 0x3f4a5a, 'box'],
  ['Vector', 'smg', 0.5, 0x2b2f35, 'box'],
  ['VSS', 'smg', 0.7, 0x3a3d33, 'box'],
  // Shotgun (6)
  ['M1014', 'shotgun', 0.92, 0x3c3f42, 'box'],
  ['M1887', 'shotgun', 0.95, 0x5a4a35, 'tube'],
  ['M590', 'shotgun', 0.88, 0x2d3136, 'tube'],
  ['MAG-7', 'shotgun', 0.8, 0x4b5a4f, 'box'],
  ['SPAS12', 'shotgun', 0.93, 0x33373b, 'box'],
  ['Trogon', 'shotgun', 0.9, 0x4f5a4a, 'tube'],
  // Sniper (5)
  ['AWM', 'sniper', 1.1, 0x2f3b33, 'box'],
  ['Kar98k', 'sniper', 1.05, 0x6d5a3a, 'box'],
  ['M24', 'sniper', 1.08, 0x3b4032, 'box'],
  ['M82B', 'sniper', 1.25, 0x4a4f54, 'box'],
  ['VSK94', 'sniper', 1.0, 0x3e3a33, 'box'],
  // Marksman (5)
  ['AC80', 'marksman', 0.9, 0x575d62, 'box'],
  ['M14', 'marksman', 0.98, 0x6a5d46, 'box'],
  ['SKS', 'marksman', 0.95, 0x6e5c3c, 'box'],
  ['SVD', 'marksman', 1.05, 0x3d3f3a, 'box'],
  ['Woodpecker', 'marksman', 0.92, 0x7a6a4f, 'box'],
  // Light Machine Gun (3)
  ['KORD', 'lmg', 0.95, 0x40464a, 'box'],
  ['M249', 'lmg', 0.98, 0x3d4238, 'box'],
  ['M60', 'lmg', 1.0, 0x4c4c44, 'box'],
  // Pistol (8)
  ['Desert Eagle', 'pistol', 0.26, 0xb8a46a, 'box'],
  ['G18', 'pistol', 0.2, 0x2a2d31, 'box'],
  ['M1873', 'pistol', 0.24, 0x6b5b45, 'box'],
  ['M1917', 'pistol', 0.25, 0x55595e, 'box'],
  ['M500', 'pistol', 0.28, 0x3a3e44, 'box'],
  ['Mini Uzi', 'pistol', 0.27, 0x2e3236, 'box'],
  ['USP', 'pistol', 0.22, 0x2b2e33, 'box'],
  ['USP-2', 'pistol', 0.22, 0x3e4248, 'box'],
  // Melee (7)
  ['Fist', 'melee', 0.12, 0xc68b59, 'none'],
  ['Frying Pan', 'melee', 0.3, 0x2b2b2e, 'none'],
  ['Machete', 'melee', 0.45, 0x9aa3ab, 'none'],
  ['Baseball Bat', 'melee', 0.7, 0xb58b5a, 'none'],
  ['Katana', 'melee', 0.7, 0xa9b1b8, 'none'],
  ['Sickle', 'melee', 0.35, 0x8a8f94, 'none'],
  ['Knife', 'melee', 0.2, 0xaab2b9, 'none'],
];

const MELEE_SHAPE: Readonly<Record<string, MeleeShape>> = {
  Fist: 'fist',
  'Frying Pan': 'pan',
  Machete: 'blade',
  'Baseball Bat': 'bat',
  Katana: 'blade',
  Sickle: 'blade',
  Knife: 'blade',
};

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const GUNS: readonly GunDef[] = ROWS.map(([name, category, length, color, magazine]) => {
  const model: GunModel = { length, color, magazine };
  if (category === 'melee') model.shape = MELEE_SHAPE[name] ?? 'blade';
  return { id: slugify(name), name, category, slot: CATEGORY_SLOT[category], model };
});

const GUN_BY_ID = new Map<string, GunDef>(GUNS.map((gun) => [gun.id, gun]));

export function findGun(id: string): GunDef | undefined {
  return GUN_BY_ID.get(id);
}

/** Stats for one gun: its category baseline, until it gets its own values. */
export function statsFor(gun: GunDef): WeaponStats {
  return CATEGORY_STATS[gun.category];
}
