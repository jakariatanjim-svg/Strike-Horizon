import {
  NewerSaveError,
  SAVE_VERSION,
  SaveError,
  decodeEnvelope,
  defaultSave,
  encodeEnvelope,
  readPayload,
  writePayload,
  type SaveData,
} from './format';
import { fromBase64, loadOrCreateKey, open, seal, toBase64, type KeyValue } from './crypto';

/**
 * Two slots and a pointer. A write goes to the slot that is not active, and the
 * pointer flips only after the new bytes are stored and read back. The old slot
 * stays intact, so it works as the backup. This is the browser version of
 * "write a temp file, then rename it".
 */

const SLOT_KEYS = ['sh.save.slot0', 'sh.save.slot1'] as const;
const POINTER_KEY = 'sh.save.active';

export interface LoadResult {
  data: SaveData;
  /** True when no save existed, or both slots were unreadable and a new save began. */
  fresh: boolean;
  /** True when the active slot was unreadable and the backup slot was used. */
  recoveredFromBackup: boolean;
}

export class SaveStore {
  private keyPromise: Promise<CryptoKey> | null = null;

  constructor(private readonly storage: KeyValue) {}

  private key(): Promise<CryptoKey> {
    if (!this.keyPromise) this.keyPromise = loadOrCreateKey(this.storage);
    return this.keyPromise;
  }

  /**
   * Loads the save. Throws NewerSaveError, and never overwrites it, when the save
   * comes from a newer build. Other damage falls back to the backup slot.
   */
  async load(): Promise<LoadResult> {
    const active = this.activeIndex();
    const order = [active, 1 - active] as const;

    for (let attempt = 0; attempt < order.length; attempt += 1) {
      const stored = this.storage.get(SLOT_KEYS[order[attempt]]);
      if (stored === null) continue;
      try {
        const data = await this.decode(stored);
        return { data, fresh: false, recoveredFromBackup: attempt > 0 };
      } catch (error) {
        if (error instanceof NewerSaveError) throw error;
        // Damaged or wrong key: try the other slot.
      }
    }

    // No slot was readable. A new save starts; the damaged slots are overwritten by the next write.
    return { data: defaultSave(), fresh: true, recoveredFromBackup: false };
  }

  /** Saves atomically. Throws when the write cannot be read back. */
  async write(data: SaveData): Promise<void> {
    const active = this.activeIndex();
    const target = 1 - active;
    const encoded = await this.encode(data);

    this.storage.set(SLOT_KEYS[target], encoded);
    if (this.storage.get(SLOT_KEYS[target]) !== encoded) {
      throw new SaveError('Save could not be read back. The previous save is kept.');
    }
    this.storage.set(POINTER_KEY, String(target));
  }

  private activeIndex(): 0 | 1 {
    return this.storage.get(POINTER_KEY) === '1' ? 1 : 0;
  }

  private async encode(data: SaveData): Promise<string> {
    const key = await this.key();
    const plain = new TextEncoder().encode(writePayload(data));
    const sealed = await seal(key, plain);
    return toBase64(encodeEnvelope(sealed.iv, sealed.ciphertext));
  }

  private async decode(stored: string): Promise<SaveData> {
    const envelope = decodeEnvelope(fromBase64(stored));
    if (envelope.version > SAVE_VERSION) throw new NewerSaveError(envelope.version);
    const key = await this.key();
    const plain = await open(key, envelope.iv, envelope.ciphertext);
    return readPayload(new TextDecoder().decode(plain));
  }
}

/** localStorage when present; memory otherwise, so the game still runs without it. */
export function browserStorage(): KeyValue {
  try {
    const probe = '__sh_probe__';
    window.localStorage.setItem(probe, probe);
    window.localStorage.removeItem(probe);
    return {
      get: (key) => window.localStorage.getItem(key),
      set: (key, value) => window.localStorage.setItem(key, value),
    };
  } catch {
    const memory = new Map<string, string>();
    return {
      get: (key) => memory.get(key) ?? null,
      set: (key, value) => {
        memory.set(key, value);
      },
    };
  }
}

let defaultStore: SaveStore | null = null;

function store(): SaveStore {
  if (!defaultStore) defaultStore = new SaveStore(browserStorage());
  return defaultStore;
}

/** Loads the player's save from this device. See SaveStore.load. */
export function loadSave(): Promise<LoadResult> {
  return store().load();
}

/** Writes the player's save to this device. See SaveStore.write. */
export function writeSave(data: SaveData): Promise<void> {
  return store().write(data);
}
