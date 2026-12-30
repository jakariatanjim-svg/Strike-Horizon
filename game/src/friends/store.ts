import type { KeyValue } from '../save/crypto';
import { browserStorage } from '../save/store';

export interface Profile {
  id: string;
  name: string;
}

export interface Friend {
  id: string;
  name: string;
}

const PROFILE_KEY = 'sh.profile';
const FRIENDS_KEY = 'sh.friends';
/** Lower case letters and digits without look-alikes. 12 characters is about 60 bits. */
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const ID_LENGTH = 12;
const DEFAULT_NAME = 'Player';
const MAX_NAME = 16;

let storage: KeyValue | null = null;
function store(): KeyValue {
  if (!storage) storage = browserStorage();
  return storage;
}

function newId(): string {
  const bytes = new Uint8Array(ID_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('');
}

/** The player's id is their friend code. It is created once and kept on this device. */
export function loadProfile(): Profile {
  const raw = store().get(PROFILE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<Profile>;
      if (typeof parsed.id === 'string' && parsed.id.length === ID_LENGTH) {
        return { id: parsed.id, name: cleanName(parsed.name) };
      }
    } catch {
      // A damaged profile is replaced below.
    }
  }
  const profile = { id: newId(), name: DEFAULT_NAME };
  store().set(PROFILE_KEY, JSON.stringify(profile));
  return profile;
}

export function saveProfileName(profile: Profile, name: string): Profile {
  const next = { ...profile, name: cleanName(name) };
  store().set(PROFILE_KEY, JSON.stringify(next));
  return next;
}

export function loadFriends(): Friend[] {
  const raw = store().get(FRIENDS_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isFriend);
  } catch {
    return [];
  }
}

/** Adds a friend, or updates the name of one already on the list. There is no limit on the count. */
export function addFriend(friends: Friend[], friend: Friend): Friend[] {
  const next = friends.some((item) => item.id === friend.id)
    ? friends.map((item) => (item.id === friend.id ? { ...item, name: friend.name } : item))
    : [...friends, friend];
  store().set(FRIENDS_KEY, JSON.stringify(next));
  return next;
}

export function isValidFriendId(value: string): boolean {
  return value.length === ID_LENGTH && [...value].every((character) => ID_ALPHABET.includes(character));
}

function cleanName(value: unknown): string {
  const text = typeof value === 'string' ? value.trim().slice(0, MAX_NAME) : '';
  return text || DEFAULT_NAME;
}

function isFriend(value: unknown): value is Friend {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<Friend>;
  return typeof candidate.id === 'string' && typeof candidate.name === 'string';
}
