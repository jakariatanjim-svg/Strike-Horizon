import * as THREE from 'three';

/** Upper bound on the device pixel ratio. Phones pay for every extra pixel. */
export const MAX_PIXEL_RATIO = 1.5;

export interface Viewport {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  dispose(): void;
}

/** Creates the WebGL renderer and a perspective camera that follows the window size. */
export function createViewport(canvas: HTMLCanvasElement): Viewport {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = false;

  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);

  const resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    // false: the canvas CSS size is set in index.html, so only the drawing buffer changes.
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  return {
    renderer,
    camera,
    dispose(): void {
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
