import * as THREE from 'three';

/**
 * A skin recolours the body of a gun. This file holds only the structure.
 * The skin catalogue comes in a later step.
 */

export type SkinPattern = 'solid' | 'stripes' | 'camo';

export interface Skin {
  id: string;
  name: string;
  color: number;
  accent: number;
  pattern: SkinPattern;
}

/**
 * Applies a skin to a model built by buildGunModel. Each gun has its own body
 * material, so a skin never leaks onto another weapon.
 */
export function applySkin(model: THREE.Object3D, skin: Skin): void {
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object.userData.skinRole !== 'body') return;
    const material = object.material as THREE.MeshStandardMaterial;
    if (skin.pattern === 'solid') {
      material.color.setHex(skin.color);
      material.map = null;
    } else {
      // The pattern texture carries the colours, so the tint stays white.
      material.color.setHex(0xffffff);
      material.map = patternTexture(skin);
    }
    material.needsUpdate = true;
  });
}

function patternTexture(skin: Skin): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is not available for skins');

  context.fillStyle = hex(skin.color);
  context.fillRect(0, 0, size, size);
  context.fillStyle = hex(skin.accent);

  if (skin.pattern === 'stripes') {
    for (let x = -size; x < size * 2; x += 48) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + 24, 0);
      context.lineTo(x + 24 - size, size);
      context.lineTo(x - size, size);
      context.closePath();
      context.fill();
    }
  } else {
    // Camouflage: fixed blobs, so the same skin always looks the same.
    let seed = skin.id.length * 9973 + 1;
    const next = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let blob = 0; blob < 40; blob += 1) {
      context.beginPath();
      context.ellipse(next() * size, next() * size, 18 + next() * 36, 12 + next() * 24, next() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
