import { MODES, type ModeId } from '../data/config';
import type { GroundPoint } from '../match/match';

/**
 * Who hears whom. This is the rule only, with no audio in it. The media
 * transport (WebRTC with Opus) is separate and reads these answers.
 *
 * - Solo: no voice at all.
 * - Duo and Squad: teammates always hear each other. The "All" button also
 *   lets the enemy team hear the speaker.
 * - Free-for-all: proximity only, within the radius below.
 * - A speaker with the mic off is heard by nobody.
 * - A listener can mute one speaker locally. Nobody else is affected.
 */

/** TEMP: proximity range for free-for-all, in metres. Not confirmed. */
export const PROXIMITY_RADIUS_TEMP = 12;

export interface VoiceSide {
  id: string;
  team: string | null;
  position: GroundPoint;
  micOn: boolean;
  /** The speaker pressed "All". Only meaningful in team modes. */
  broadcastAll: boolean;
  /** Listener side only: speakers this listener muted for themselves. */
  muted: ReadonlySet<string>;
}

export function canHear(mode: ModeId, speaker: VoiceSide, listener: VoiceSide): boolean {
  if (speaker.id === listener.id) return false;
  if (MODES[mode].voice === 'none') return false;
  if (!speaker.micOn) return false;
  if (listener.muted.has(speaker.id)) return false;

  if (MODES[mode].voice === 'proximity') {
    const dx = speaker.position.x - listener.position.x;
    const dz = speaker.position.z - listener.position.z;
    return dx * dx + dz * dz <= PROXIMITY_RADIUS_TEMP * PROXIMITY_RADIUS_TEMP;
  }

  // Team modes: a teammate always hears; an enemy hears only when "All" is on.
  const sameTeam = speaker.team !== null && speaker.team === listener.team;
  return sameTeam || speaker.broadcastAll;
}
