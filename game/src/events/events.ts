/**
 * Timed match events. Each event fires once when the match clock reaches its
 * time. The list is TEMP: the owner has not confirmed the final events yet,
 * so these are placeholders that show the mechanism works.
 */

export interface MatchEventDef {
  id: string;
  label: string;
  atSeconds: number;
}

/** TEMP: event schedule, measured on the match clock. */
export const MATCH_EVENTS_TEMP: readonly MatchEventDef[] = [
  { id: 'supply-drop', label: 'Supply drop incoming', atSeconds: 300 },
  { id: 'bandit-alarm', label: 'Bandits are on the move', atSeconds: 600 },
];

export interface EventTracker {
  fired: Set<string>;
}

export function createEventTracker(): EventTracker {
  return { fired: new Set() };
}

/** Returns the events that become due now, each one only once. */
export function dueEvents(
  tracker: EventTracker,
  elapsedSeconds: number,
  schedule: readonly MatchEventDef[] = MATCH_EVENTS_TEMP,
): MatchEventDef[] {
  const due: MatchEventDef[] = [];
  for (const event of schedule) {
    if (tracker.fired.has(event.id)) continue;
    if (elapsedSeconds >= event.atSeconds) {
      tracker.fired.add(event.id);
      due.push(event);
    }
  }
  return due;
}
