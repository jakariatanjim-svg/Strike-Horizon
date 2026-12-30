import * as THREE from 'three';

/**
 * Procedural textures drawn on a canvas, so the game needs no image files.
 * A tiled ground and a plain panel surface are enough for the arena and range.
 */

function canvasContext(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return { canvas, ctx };
}

function speckle(ctx: CanvasRenderingContext2D, size: number, base: number, count: number): void {
  for (let index = 0; index < count; index += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = base + Math.floor(Math.random() * 46 - 23);
    ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade - 4}, 0.42)`;
    ctx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 2);
  }
}

/** Concrete ground in tiles with seams and grime. Repeats across the field. */
export function groundTexture(repeat: number): THREE.CanvasTexture {
  const size = 512;
  const { canvas, ctx } = canvasContext(size);
  ctx.fillStyle = 'rgb(96, 102, 84)';
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, size, 110, 3400);
  ctx.strokeStyle = 'rgba(38, 42, 34, 0.85)';
  ctx.lineWidth = 4;
  const tile = size / 2;
  for (let index = 0; index <= 2; index += 1) {
    ctx.beginPath();
    ctx.moveTo(index * tile, 0);
    ctx.lineTo(index * tile, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, index * tile);
    ctx.lineTo(size, index * tile);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A painted panel: a base colour, grime, and a few horizontal bands. */
export function panelTexture(base: [number, number, number]): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = canvasContext(size);
  const [r, g, b] = base;
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, size, 90, 900);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  for (let y = 40; y < size; y += 88) ctx.fillRect(0, y, size, 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
