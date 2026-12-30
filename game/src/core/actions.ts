/**
 * Named actions and the small helpers that sit between raw input and gameplay.
 * Gameplay asks for "fire", never for a key, so bindings can change later.
 */

export type ButtonAction = 'fire' | 'reload' | 'aim';

export interface Vec2 {
  x: number;
  y: number;
}

const ZERO: Vec2 = { x: 0, y: 0 };

/**
 * Radial deadzone on the length of the vector, not per axis, so diagonals are not
 * clipped into the axes. The result rescales from the edge of the deadzone, and
 * its length never exceeds 1.
 */
export function radialDeadzone(x: number, y: number, deadzone = 0.2): Vec2 {
  if (!(deadzone >= 0 && deadzone < 1)) return ZERO;
  const magnitude = Math.hypot(x, y);
  if (magnitude <= deadzone) return ZERO;
  const scaled = Math.min((magnitude - deadzone) / (1 - deadzone), 1);
  return { x: (x / magnitude) * scaled, y: (y / magnitude) * scaled };
}

/**
 * Remembers a discrete press for a short game-time window, so a press made a little
 * early still fires once the action becomes legal. The clock is game time, so the
 * window freezes during pause.
 */
export class ActionBuffer {
  private readonly pressedAt = new Map<ButtonAction, number>();

  constructor(private readonly windowSeconds = 0.15) {}

  press(action: ButtonAction, now: number): void {
    this.pressedAt.set(action, now);
  }

  /** Returns true once for a press that is still inside the window. */
  consume(action: ButtonAction, now: number): boolean {
    const time = this.pressedAt.get(action);
    this.pressedAt.delete(action);
    return time !== undefined && now - time <= this.windowSeconds;
  }

  clear(): void {
    this.pressedAt.clear();
  }
}
