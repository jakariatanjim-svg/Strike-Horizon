import * as THREE from 'three';
import { box, MaterialCache } from '../core/geometry';
import type { LootBox } from './loot';

/**
 * Draws loot boxes from their plain state. The view never changes the
 * simulation; it only copies position and collected state onto meshes.
 */
export class LootBoxView {
  readonly group = new THREE.Group();

  private readonly meshes: THREE.Mesh[] = [];
  private readonly geometry = box(0.6, 0.4, 0.6);
  private readonly materials = new MaterialCache();

  sync(boxes: readonly LootBox[]): void {
    while (this.meshes.length < boxes.length) {
      const mesh = new THREE.Mesh(this.geometry, this.materials.standard(0xd8a93c, 0.5, 0.2));
      mesh.position.y = 0.2;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
    boxes.forEach((lootBox, index) => {
      const mesh = this.meshes[index];
      mesh.position.x = lootBox.position.x;
      mesh.position.z = lootBox.position.z;
      mesh.visible = !lootBox.collected;
    });
  }

  dispose(): void {
    this.meshes.length = 0;
    this.group.clear();
    this.geometry.dispose();
    this.materials.dispose();
  }
}
