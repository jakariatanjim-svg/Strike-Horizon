import { DEFAULT_LOADOUT } from '../data/config';

/**
 * Save file layout (binary):
 *   bytes 0-3   magic "SHSV"
 *   bytes 4-5   format version, big-endian, readable before decryption
 *   bytes 6-17  AES-GCM IV (12 bytes)
 *   bytes 18-   AES-GCM ciphertext of the UTF-8 JSON payload, with its 16-byte tag
 */

/** Current save schema. Bump it and add a migration for every change. */
export const SAVE_VERSION = 1;

const MAGIC = 'SHSV';
const HEADER_BYTES = 6;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** TEMP: TAKA a new player starts with. */
export const STARTING_TAKA = 0;

export interface Loadout {
  primary: string | null;
  secondary: string | null;
  pistol: string;
  knife: string;
}

export interface Settings {
  masterVolume: number;
  mouseSensitivity: number;
}

export interface SaveData {
  version: number;
  taka: number;
  /** Item ids the player owns. */
  owned: string[];
  /** Item ids kept safe in the stash. */
  stash: string[];
  loadout: Loadout;
  settings: Settings;
}

export class SaveError extends Error {}

export class NewerSaveError extends SaveError {
  constructor(readonly foundVersion: number) {
    super(`Save version ${foundVersion} is newer than this build (${SAVE_VERSION})`);
  }
}

export class InsufficientTakaError extends Error {
  constructor(readonly needed: number, readonly have: number) {
    super(`Need ${needed} TAKA, have ${have}`);
  }
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    taka: STARTING_TAKA,
    owned: [],
    stash: [],
    // No strong weapon at the start: the big-gun slots are empty.
    loadout: {
      primary: null,
      secondary: null,
      pistol: DEFAULT_LOADOUT.pistolId,
      knife: DEFAULT_LOADOUT.knifeId,
    },
    settings: { masterVolume: 1, mouseSensitivity: 1 },
  };
}

/**
 * Migrations run in order, from the stored version to SAVE_VERSION. Keep every one
 * forever. Deleting one would strand every save of that version.
 */
type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;
const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export function encodeEnvelope(iv: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(HEADER_BYTES + IV_BYTES + ciphertext.length);
  for (let index = 0; index < MAGIC.length; index += 1) {
    bytes[index] = MAGIC.charCodeAt(index);
  }
  new DataView(bytes.buffer).setUint16(4, SAVE_VERSION);
  bytes.set(iv, HEADER_BYTES);
  bytes.set(ciphertext, HEADER_BYTES + IV_BYTES);
  return bytes;
}

export interface Envelope {
  version: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
}

export function decodeEnvelope(bytes: Uint8Array): Envelope {
  if (bytes.length < HEADER_BYTES + IV_BYTES + TAG_BYTES) throw new SaveError('Save file is too short');
  for (let index = 0; index < MAGIC.length; index += 1) {
    if (bytes[index] !== MAGIC.charCodeAt(index)) throw new SaveError('Not a Strike Horizon save file');
  }
  const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(4);
  return {
    version,
    iv: bytes.slice(HEADER_BYTES, HEADER_BYTES + IV_BYTES),
    ciphertext: bytes.slice(HEADER_BYTES + IV_BYTES),
  };
}

/** Parses a decrypted payload, migrates it to the current version and checks every field. */
export function readPayload(text: string): SaveData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('Save payload is not valid JSON');
  }
  if (!isRecord(raw)) throw new SaveError('Save payload is not an object');

  let data: Record<string, unknown> = raw;
  let version = Number(data.version);
  if (!Number.isInteger(version) || version < 1) throw new SaveError('Save has no valid version');
  if (version > SAVE_VERSION) throw new NewerSaveError(version);
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new SaveError(`No migration from save version ${version}`);
    data = migrate(data);
    version += 1;
    data.version = version;
  }
  return validate(data);
}

export function writePayload(data: SaveData): string {
  return JSON.stringify(data);
}

/** Pure helpers. They return a new save and never change the one they are given. */
export function addTaka(data: SaveData, amount: number): SaveData {
  assertWholeAmount(amount);
  return { ...data, taka: data.taka + amount };
}

export function spendTaka(data: SaveData, amount: number): SaveData {
  assertWholeAmount(amount);
  if (data.taka < amount) throw new InsufficientTakaError(amount, data.taka);
  return { ...data, taka: data.taka - amount };
}

function assertWholeAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('TAKA amounts must be whole numbers, zero or more');
  }
}

function validate(raw: Record<string, unknown>): SaveData {
  const fail = (field: string): never => {
    throw new SaveError(`Save field "${field}" is invalid`);
  };
  const isText = (value: unknown): value is string => typeof value === 'string';
  const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

  if (!Number.isSafeInteger(raw.taka) || (raw.taka as number) < 0) fail('taka');
  if (!isIdList(raw.owned)) fail('owned');
  if (!isIdList(raw.stash)) fail('stash');

  const loadout = raw.loadout;
  if (!isRecord(loadout)) fail('loadout');
  const big = (value: unknown): boolean => value === null || isText(value);
  if (!big(loadout.primary) || !big(loadout.secondary)) fail('loadout');
  if (!isText(loadout.pistol) || !isText(loadout.knife)) fail('loadout');

  const settings = raw.settings;
  if (!isRecord(settings)) fail('settings');
  if (typeof settings.masterVolume !== 'number' || typeof settings.mouseSensitivity !== 'number') fail('settings');

  return {
    version: SAVE_VERSION,
    taka: raw.taka as number,
    owned: raw.owned as string[],
    stash: raw.stash as string[],
    loadout: {
      primary: loadout.primary as string | null,
      secondary: loadout.secondary as string | null,
      pistol: loadout.pistol as string,
      knife: loadout.knife as string,
    },
    settings: {
      masterVolume: clamp(settings.masterVolume as number, 0, 1),
      mouseSensitivity: clamp(settings.mouseSensitivity as number, 0.1, 5),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
