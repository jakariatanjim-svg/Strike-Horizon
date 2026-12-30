import { LOOT_TEMP, MODES, type ModeId } from '../data/config';
import type { GroundPoint } from './match';

/**
 * Loot boxes as plain state. Spawn positions are a deterministic placeholder
 * ring until a map exists, and contents are not settled yet, so a pickup
 * only changes the collected state. Nothing here writes to the save.
 */

export interface LootBox {
  id: number;
  position: GroundPoint;
  collected: boolean;
  /** Slot that picked the box up, once collected. */
  collectedBySlot: number | null;
  /** TEMP: what is inside. Empty until the contents are decided. */
  content: string | null;
}

/** Boxes for a match, scaled down for Solo by the mode's loot scale. */
export function spawnLootBoxes(mode: ModeId): LootBox[] {
  const count = Math.round(LOOT_TEMP.baseCount * MODES[mode].lootScale);
  return Array.from({ length: count }, (_, index) => {
    const angle = index * 2.399963;
    const radius = 5 + (index % 4) * 3;
    return {
      id: index,
      position: { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius },
      collected: false,
      collectedBySlot: null,
      content: null,
    };
  });
}

/**
 * Picks up the first uncollected box within the pickup radius of a position.
 * A box can be picked up once; later attempts at it do nothing.
 */
export function tryPickup(boxes: LootBox[], position: GroundPoint, slot: number): LootBox | null {
  const radius = LOOT_TEMP.pickupRadius;
  for (const box of boxes) {
    if (box.collected) continue;
    const dx = box.position.x - position.x;
    const dz = box.position.z - position.z;
    if (dx * dx + dz * dz <= radius * radius) {
      box.collected = true;
      box.collectedBySlot = slot;
      return box;
    }
  }
  return null;
}
