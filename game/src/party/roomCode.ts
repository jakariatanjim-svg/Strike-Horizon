import { ONLINE } from '../data/config';
import { secureRandom } from './rules';

/** No 0, O, 1 or I, so a code read aloud or copied by hand stays clear. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newRoomCode(): string {
  let code = '';
  for (let index = 0; index < ONLINE.roomCodeLength; index += 1) {
    code += ALPHABET[Math.floor(secureRandom() * ALPHABET.length)];
  }
  return code;
}

/** Accepts lower case, spaces and dashes. Returns null when the code cannot be valid. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== ONLINE.roomCodeLength) return null;
  for (const character of code) {
    if (!ALPHABET.includes(character)) return null;
  }
  return code;
}
