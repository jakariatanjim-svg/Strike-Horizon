import type { Category } from './guns';

/**
 * Game rules in one place. Values marked TEMP are placeholders until the
 * owner confirms them, and they are listed in the report.
 */

export type ModeId = 'solo' | 'duo' | 'squad' | 'ffa';

export interface ModeRule {
  label: string;
  maxPlayers: number;
  teamSize: number;
  /** Solo is offline: no network, and the empty slots are filled by bots. */
  offline: boolean;
  voice: 'team-and-all' | 'proximity' | 'none';
  /** Multiplier for loot spawned in this mode. TEMP. */
  lootScale: number;
}

export const MODES: Readonly<Record<ModeId, ModeRule>> = {
  solo: { label: 'Solo', maxPlayers: 16, teamSize: 1, offline: true, voice: 'none', lootScale: 0.6 },
  duo: { label: 'Duo', maxPlayers: 10, teamSize: 2, offline: false, voice: 'team-and-all', lootScale: 1 },
  squad: { label: 'Squad', maxPlayers: 8, teamSize: 4, offline: false, voice: 'team-and-all', lootScale: 1 },
  ffa: { label: 'Free-for-all', maxPlayers: 10, teamSize: 1, offline: false, voice: 'proximity', lootScale: 1 },
};

/**
 * A party is a group of friends who queue together. Solo has no party voice.
 * Empty match slots are filled with bots. TEMP: the owner may change the limit later.
 */
export const PARTY = {
  maxSize: 10,
} as const;

export const RESPAWN = {
  /** Seconds after death before the player comes back with the default loadout. */
  delaySeconds: 5,
  /** No respawn in the last this many seconds of a match. TEMP. */
  lastSeconds: 120,
} as const;

/** TEMP defaults. Changing these only needs the value edited here. */
export const DEFAULT_LOADOUT = {
  pistolId: 'usp',
  knifeId: 'knife',
} as const;

export const CURRENCY_NAME = 'TAKA';

export interface CrateTier {
  name: string;
  percent: number;
}

/** Crate odds, shown to the player. Each crate gives one item. */
export const CRATE_RATES: readonly CrateTier[] = [
  { name: 'Common', percent: 55 },
  { name: 'Uncommon', percent: 25 },
  { name: 'Rare', percent: 12 },
  { name: 'Epic', percent: 6 },
  { name: 'Legendary', percent: 2 },
];

/** TEMP: price of one crate in TAKA. Not confirmed by the owner yet. */
export const CRATE_PRICE_TAKA = 500;

/** Fixed merchant price for a primary or secondary weapon. The same for every player. TEMP. */
export const MERCHANT_PRICE_TAKA: Readonly<Partial<Record<Category, number>>> = {
  assault: 1500,
  smg: 1200,
  shotgun: 1300,
  sniper: 1800,
  marksman: 1600,
  lmg: 2000,
};

export const MATCH_TEMP = {
  mapId: 'TBD',
  durationSeconds: 900,
  extractionLockSeconds: 120,
} as const;

/**
 * Loot box placeholders until a map and contents are settled. The count is
 * scaled by each mode's lootScale, so Solo gets fewer boxes than a full mode.
 */
export const LOOT_TEMP = {
  baseCount: 10,
  pickupRadius: 1.5,
} as const;

/**
 * Combat numbers for the solo match. Every value is TEMP: a first guess so the
 * flow can be played and tuned, not a balance decision.
 */
export const COMBAT_TEMP = {
  playerHp: 100,
  botHp: 100,
  playerSpeed: 5.5,
  botSpeed: 3.2,
  botFireSeconds: 1.2,
  botHitChance: 0.3,
  botDamage: 8,
  botSightMeters: 30,
  botEngageMeters: 16,
  eyeHeight: 1.6,
  playerRadius: 0.4,
  lookRadiansPerPixel: 0.0045,
  pitchLimit: 1.4,
} as const;

/**
 * Online settings. The project has no server of its own, so every service here
 * is a free public one. See the report for what each one was checked against.
 */
export const ONLINE = {
  /** ntfy.sh carries only short signaling messages: join requests, offers, answers and invites. */
  signalingBase: 'https://ntfy.sh',
  topicPrefix: 'sh',
  /** Free public STUN servers run by Google. */
  stunUrls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  /** Open Relay Project TURN, using its published shared-secret login. */
  turnUrls: [
    'turn:staticauth.openrelay.metered.ca:80',
    'turn:staticauth.openrelay.metered.ca:443',
    'turn:staticauth.openrelay.metered.ca:443?transport=tcp',
  ],
  turnSecret: 'openrelayprojectsecret',
  turnCredentialSeconds: 86400,
  roomCodeLength: 6,
  /** TEMP: time one connection attempt gets before the next rung of the ladder. */
  attemptMs: 10000,
  /** TEMP: time the host keeps a seat for a joining player who has not connected yet. */
  joinSeatMs: 30000,
} as const;
