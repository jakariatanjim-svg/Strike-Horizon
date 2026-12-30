import type { GroundPoint } from './match';

/**
 * Match bots. They do not spawn like players and do not move. Each one
 * stays in its zone; when killed, it comes back in the same zone after a
 * delay. Bot behaviour beyond this (aim, patrol, reactions) is not settled.
 */

export interface BotZone {
  id: string;
  center: GroundPoint;
  count: number;
}

export interface Bot {
  id: string;
  zone: string;
  position: GroundPoint;
  alive: boolean;
  respawnAtSeconds: number | null;
}

/** TEMP: the respawn window for a bot, in simulation seconds. Owner asked for about 2 to 4 minutes. */
export const BOT_RESPAWN_TEMP = { minSeconds: 120, maxSeconds: 240 } as const;

/** TEMP zone placeholders until the map exists. Only the rule is real here. */
export const BOT_ZONES_TEMP: readonly BotZone[] = [
  { id: 'zone-a', center: { x: -12, z: 0 }, count: 3 },
  { id: 'zone-b', center: { x: 12, z: 0 }, count: 3 },
  { id: 'zone-c', center: { x: 0, z: -12 }, count: 2 },
];

export function createBots(zones: readonly BotZone[] = BOT_ZONES_TEMP): Bot[] {
  const bots: Bot[] = [];
  for (const zone of zones) {
    for (let index = 0; index < zone.count; index += 1) {
      const angle = (index / zone.count) * Math.PI * 2;
      const offset = 1.5;
      bots.push({
        id: `${zone.id}-${index}`,
        zone: zone.id,
        position: { x: zone.center.x + Math.cos(angle) * offset, z: zone.center.z + Math.sin(angle) * offset },
        alive: true,
        respawnAtSeconds: null,
      });
    }
  }
  return bots;
}

/**
 * Kills a bot and books its return on the simulation clock. `random` returns
 * a value from 0 up to 1 and is injected so the delay can be fixed in tests.
 */
export function killBot(bots: Bot[], id: string, nowSeconds: number, random: () => number = Math.random): boolean {
  const bot = bots.find((entry) => entry.id === id);
  if (!bot || !bot.alive) return false;
  const { minSeconds, maxSeconds } = BOT_RESPAWN_TEMP;
  const delay = minSeconds + random() * (maxSeconds - minSeconds);
  bot.alive = false;
  bot.respawnAtSeconds = nowSeconds + delay;
  return true;
}

/** Brings back every bot whose return time has come, in its own zone. */
export function updateBots(bots: Bot[], nowSeconds: number): void {
  for (const bot of bots) {
    if (!bot.alive && bot.respawnAtSeconds !== null && nowSeconds >= bot.respawnAtSeconds) {
      bot.alive = true;
      bot.respawnAtSeconds = null;
    }
  }
}
