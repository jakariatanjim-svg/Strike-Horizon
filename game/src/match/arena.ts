import * as THREE from 'three';
import { box, MaterialCache } from '../core/geometry';
import { groundTexture, panelTexture } from '../render/textures';

/**
 * The solo arena: a square field with walls, cover and one extraction zone.
 * Everything is built from boxes in code, so there are no art files. This is
 * a first layout to play on, not a final map design.
 */

/** A solid box on the ground, from y = 0 up to `height`. */
export interface Block {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface Extraction {
  x: number;
  z: number;
  radius: number;
}

export interface Arena {
  group: THREE.Group;
  blocks: Block[];
  extraction: Extraction;
  /** Half the width of the playable field, in metres. */
  half: number;
}

/** Half the field size in metres. The field is a square around the origin. */
const HALF = 40;
const WALL_HEIGHT = 4;

/**
 * Cover pieces: centre x, centre z, width along x, depth along z, height.
 * Placed clear of the player spawn, the bot anchors and the extraction zone.
 */
const COVER: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-20, -18, 4, 2, 1.6],
  [18, -20, 2, 6, 1.6],
  [22, 14, 4, 4, 2.2],
  [-24, 20, 2, 8, 1.6],
  [0, 24, 6, 2, 1.6],
  [-8, 30, 3, 3, 1.6],
  [10, -30, 6, 2, 1.6],
  [30, -6, 2, 8, 2.2],
  [-30, -8, 3, 3, 1.6],
  [-3, -24, 4, 2, 1.6],
  [26, 28, 3, 3, 1.6],
  [14, 4, 2, 2, 2.2],
  [-14, -4, 2, 2, 2.2],
  [4, -14, 2, 2, 2.2],
];

const EXTRACTION: Extraction = { x: -30, z: 30, radius: 3 };

/** Builds the arena into `scene` and returns its blocks for movement and shots. */
export function buildArena(scene: THREE.Scene): Arena {
  const group = new THREE.Group();
  const materials = new MaterialCache();
  const blocks: Block[] = [];
  const wallMaterial = new THREE.MeshStandardMaterial({ map: panelTexture([74, 84, 98]), roughness: 0.85 });
  const coverMaterial = new THREE.MeshStandardMaterial({ map: panelTexture([128, 120, 102]), roughness: 0.8 });
  const pillarMaterial = new THREE.MeshStandardMaterial({ map: panelTexture([150, 96, 52]), roughness: 0.7 });

  const addBlock = (block: Block, material: THREE.Material): void => {
    blocks.push(block);
    const mesh = new THREE.Mesh(
      box(block.maxX - block.minX, block.height, block.maxZ - block.minZ),
      material,
    );
    mesh.position.set(
      (block.minX + block.maxX) / 2,
      block.height / 2,
      (block.minZ + block.maxZ) / 2,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // Four outer walls, just outside the field.
  addBlock({ minX: -HALF - 1, maxX: HALF + 1, minZ: HALF, maxZ: HALF + 1, height: WALL_HEIGHT }, wallMaterial);
  addBlock({ minX: -HALF - 1, maxX: HALF + 1, minZ: -HALF - 1, maxZ: -HALF, height: WALL_HEIGHT }, wallMaterial);
  addBlock({ minX: -HALF - 1, maxX: -HALF, minZ: -HALF, maxZ: HALF, height: WALL_HEIGHT }, wallMaterial);
  addBlock({ minX: HALF, maxX: HALF + 1, minZ: -HALF, maxZ: HALF, height: WALL_HEIGHT }, wallMaterial);

  for (const [x, z, width, depth, height] of COVER) {
    addBlock(
      { minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2, height },
      height >= 2 ? pillarMaterial : coverMaterial,
    );
  }

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshStandardMaterial({ map: groundTexture(16), roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);


  const zone = new THREE.Mesh(
    new THREE.CylinderGeometry(EXTRACTION.radius, EXTRACTION.radius, 0.05, 32),
    new THREE.MeshStandardMaterial({
      color: 0x2fb36a,
      emissive: 0x1b7a43,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.5,
    }),
  );
  zone.position.set(EXTRACTION.x, 0.03, EXTRACTION.z);
  group.add(zone);

  const beacon = new THREE.Mesh(box(0.3, 6, 0.3), materials.standard(0x2fb36a, 0.4, 0));
  beacon.position.set(EXTRACTION.x, 3, EXTRACTION.z);
  beacon.castShadow = true;
  group.add(beacon);

  scene.add(group);
  return { group, blocks, extraction: EXTRACTION, half: HALF };
}

/** True when a circle at (x, z) with `radius` overlaps any block. */
export function isBlocked(x: number, z: number, radius: number, blocks: readonly Block[]): boolean {
  return blocks.some(
    (block) =>
      x + radius > block.minX && x - radius < block.maxX && z + radius > block.minZ && z - radius < block.maxZ,
  );
}

/**
 * Moves a circle by (dx, dz), one axis at a time, so it slides along walls
 * instead of stopping dead on them.
 */
export function moveWithCollision(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  blocks: readonly Block[],
): { x: number; z: number } {
  let nextX = x + dx;
  if (isBlocked(nextX, z, radius, blocks)) nextX = x;
  let nextZ = z + dz;
  if (isBlocked(nextX, nextZ, radius, blocks)) nextZ = z;
  return { x: nextX, z: nextZ };
}
