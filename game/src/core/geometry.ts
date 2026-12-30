import * as THREE from 'three';

/** Every model in the game is built here from code. No model files are loaded. */

export function box(width: number, height: number, depth: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(width, height, depth);
}

export function cylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments = 24,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
}

/** Turns a profile (x = radius, y = height) into a round solid, such as a grip or a bat. */
export function lathe(profile: ReadonlyArray<readonly [number, number]>, segments = 24): THREE.BufferGeometry {
  const points = profile.map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(points, segments);
}

/** Extrudes a closed 2D outline (x, y) to a thickness, centred on its origin. */
export function extrudeOutline(
  outline: ReadonlyArray<readonly [number, number]>,
  depth: number,
  bevel = 0.004,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  outline.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geometry.center();
  return geometry;
}

/**
 * Shares standard materials between meshes that look the same.
 * Skins must not use this cache, because they change the material they get.
 */
export class MaterialCache {
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();

  standard(color: number, roughness = 0.6, metalness = 0.1): THREE.MeshStandardMaterial {
    const key = `${color}:${roughness}:${metalness}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.materials.set(key, material);
    }
    return material;
  }

  dispose(): void {
    this.materials.forEach((material) => material.dispose());
    this.materials.clear();
  }
}
