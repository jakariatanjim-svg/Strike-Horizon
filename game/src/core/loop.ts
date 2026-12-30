import * as THREE from 'three';

/** Fixed simulation step: 60 updates a second, whatever the display rate is. */
export const STEP_SECONDS = 1 / 60;

/** The most real time one frame may add. A longer stall is dropped on purpose. */
const MAX_FRAME_SECONDS = 0.1;

export interface Simulation {
  /** Advances the game state by one fixed step. */
  update(step: number): void;
  /** Draws the state; alpha is how far we are into the next step, from 0 to 1. */
  render(alpha: number): void;
}

/**
 * Drives the simulation from renderer.setAnimationLoop with a fixed timestep.
 * Pauses while the tab is hidden, and resumes without a time jump.
 */
export class GameLoop {
  private readonly timer = new THREE.Timer();
  private accumulator = 0;
  private hidden = false;
  private running = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly simulation: Simulation,
  ) {}

  get paused(): boolean {
    return this.hidden;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer.connect(document);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.setAnimationLoop(this.frame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.renderer.setAnimationLoop(null);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.timer.dispose();
  }

  private readonly onVisibilityChange = (): void => {
    this.hidden = document.hidden;
    this.accumulator = 0;
  };

  private readonly frame = (): void => {
    this.timer.update();
    if (this.hidden) return;

    const delta = Math.min(Math.max(this.timer.getDelta(), 0), MAX_FRAME_SECONDS);
    this.accumulator += delta;
    while (this.accumulator >= STEP_SECONDS) {
      this.simulation.update(STEP_SECONDS);
      this.accumulator -= STEP_SECONDS;
    }
    this.simulation.render(this.accumulator / STEP_SECONDS);
  };
}
