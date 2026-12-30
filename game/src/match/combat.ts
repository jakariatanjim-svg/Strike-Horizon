import type { Block } from './arena';
import type { Pellet } from '../weapons/weaponState';

/**
 * Shot geometry for the solo match. People are upright cylinders, blocks are
 * boxes, and a shot hits the nearest person that is closer than the first wall.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Target {
  id: string;
  x: number;
  z: number;
}

/** Unit direction of one pellet, from the view angles plus the pellet's offset. */
export function shotDirection(yaw: number, pitch: number, pellet: Pellet): Vec3 {
  const horizontal = yaw + pellet.yaw;
  const vertical = pitch + pellet.pitch;
  return {
    x: -Math.sin(horizontal) * Math.cos(vertical),
    y: Math.sin(vertical),
    z: -Math.cos(horizontal) * Math.cos(vertical),
  };
}

/** Distance along a unit ray to a block, or null when it misses or starts inside it. */
function blockDistance(origin: Vec3, dir: Vec3, block: Block): number | null {
  let near = -Infinity;
  let far = Infinity;
  const slabs: Array<[number, number, number, number]> = [
    [origin.x, dir.x, block.minX, block.maxX],
    [origin.y, dir.y, 0, block.height],
    [origin.z, dir.z, block.minZ, block.maxZ],
  ];
  for (const [start, speed, low, high] of slabs) {
    if (Math.abs(speed) < 1e-12) {
      if (start < low || start > high) return null;
      continue;
    }
    let enter = (low - start) / speed;
    let exit = (high - start) / speed;
    if (enter > exit) {
      const swap = enter;
      enter = exit;
      exit = swap;
    }
    near = Math.max(near, enter);
    far = Math.min(far, exit);
    if (near > far) return null;
  }
  if (far < 0 || near < 0) return null;
  return near;
}

/** Distance along a unit ray to an upright cylinder, or null. */
function personDistance(origin: Vec3, dir: Vec3, target: Target, radius: number, height: number): number | null {
  const ox = origin.x - target.x;
  const oz = origin.z - target.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-12) return null;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let distance = (-b - root) / (2 * a);
  if (distance < 0) {
    distance = (-b + root) / (2 * a);
    if (distance < 0) return null;
  }
  const y = origin.y + dir.y * distance;
  if (y < 0 || y > height) return null;
  return distance;
}

/**
 * The id of the nearest target hit before the first block and within
 * `maxDistance`, or null. `dir` must be a unit vector.
 */
export function nearestTarget(
  origin: Vec3,
  dir: Vec3,
  maxDistance: number,
  blocks: readonly Block[],
  targets: readonly Target[],
  radius: number,
  height: number,
): string | null {
  let wall = maxDistance;
  for (const block of blocks) {
    const distance = blockDistance(origin, dir, block);
    if (distance !== null && distance < wall) wall = distance;
  }
  let best: string | null = null;
  let bestDistance = wall;
  for (const target of targets) {
    const distance = personDistance(origin, dir, target, radius, height);
    if (distance !== null && distance <= bestDistance) {
      best = target.id;
      bestDistance = distance;
    }
  }
  return best;
}
