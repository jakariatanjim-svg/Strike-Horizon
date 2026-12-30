import { ButtonAction, Vec2, radialDeadzone } from './actions';

/** Keyboard keys (event.code) that move the player. */
const KEY_MOVE: Readonly<Record<string, Vec2>> = {
  KeyW: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: 1 },
  KeyS: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: -1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/** Keyboard keys (event.code) bound to actions. */
const KEY_ACTION: Readonly<Record<string, ButtonAction>> = {
  Space: 'fire',
  KeyR: 'reload',
  KeyQ: 'aim',
};

/** Mouse buttons (event.button) bound to actions, for pointer events of type mouse. */
const MOUSE_ACTION: Readonly<Record<number, ButtonAction>> = {
  0: 'fire',
  2: 'aim',
};

/** Pixels of drag from the stick origin that count as full deflection. */
const STICK_RADIUS = 60;

interface Stick {
  originX: number;
  originY: number;
  x: number;
  y: number;
}

/**
 * One input layer for keyboard, mouse and touch. Gameplay reads actions here and
 * never touches raw events. Touch overlay buttons attach with bindTouchButton.
 */
export class InputManager {
  private readonly heldBy = new Map<ButtonAction, number>();
  private readonly edges = new Set<ButtonAction>();
  private readonly keysDown = new Set<string>();
  private readonly sticks = new Map<number, Stick>();
  private readonly lookPointers = new Map<number, { x: number; y: number }>();
  private readonly buttonPointers = new Map<number, ButtonAction>();
  private look: Vec2 = { x: 0, y: 0 };
  private readonly cleanup: Array<() => void> = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.listen(window, 'keydown', this.onKeyDown);
    this.listen(window, 'keyup', this.onKeyUp);
    this.listen(window, 'blur', this.releaseEverything);
    this.listen(canvas, 'pointerdown', this.onCanvasPointerDown);
    this.listen(canvas, 'contextmenu', (event: Event) => event.preventDefault());
    this.listen(canvas, 'click', this.requestPointerLock);
    this.listen(window, 'pointermove', this.onPointerMove);
    this.listen(window, 'pointerup', this.onPointerEnd);
    this.listen(window, 'pointercancel', this.onPointerEnd);
    this.listen(document, 'mousemove', this.onMouseMove);
  }

  /** Movement from keys and the left-side stick. Length is at most 1. */
  move(): Vec2 {
    let x = 0;
    let y = 0;
    this.keysDown.forEach((code) => {
      const direction = KEY_MOVE[code];
      if (direction) {
        x += direction.x;
        y += direction.y;
      }
    });
    this.sticks.forEach((stick) => {
      x += (stick.x - stick.originX) / STICK_RADIUS;
      y += (stick.originY - stick.y) / STICK_RADIUS;
    });
    return radialDeadzone(clamp(x), clamp(y));
  }

  /** Look movement since the last call, in pixels, then reset to zero. */
  takeLook(): Vec2 {
    const value = this.look;
    this.look = { x: 0, y: 0 };
    return value;
  }

  isHeld(action: ButtonAction): boolean {
    return (this.heldBy.get(action) ?? 0) > 0;
  }

  /** True when the action started since the last endStep call. */
  wasPressed(action: ButtonAction): boolean {
    return this.edges.has(action);
  }

  /** Clears the press edges. Call once after each simulation step. */
  endStep(): void {
    this.edges.clear();
  }

  /** Routes a touch button element to an action. Returns a function that unbinds it. */
  bindTouchButton(element: HTMLElement, action: ButtonAction): () => void {
    const onDown = (event: PointerEvent): void => {
      event.preventDefault();
      this.buttonPointers.set(event.pointerId, action);
      this.press(action);
    };
    element.addEventListener('pointerdown', onDown);
    return () => element.removeEventListener('pointerdown', onDown);
  }

  dispose(): void {
    this.cleanup.forEach((remove) => remove());
    this.cleanup.length = 0;
    this.releaseEverything();
  }

  private press(action: ButtonAction): void {
    const count = this.heldBy.get(action) ?? 0;
    this.heldBy.set(action, count + 1);
    if (count === 0) this.edges.add(action);
  }

  private release(action: ButtonAction): void {
    const count = this.heldBy.get(action) ?? 0;
    if (count <= 1) this.heldBy.delete(action);
    else this.heldBy.set(action, count - 1);
  }

  private readonly releaseEverything = (): void => {
    this.heldBy.clear();
    this.keysDown.clear();
    this.sticks.clear();
    this.lookPointers.clear();
    this.buttonPointers.clear();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (KEY_MOVE[event.code]) {
      this.keysDown.add(event.code);
      event.preventDefault();
    }
    const action = KEY_ACTION[event.code];
    if (action && !event.repeat) {
      this.press(action);
      event.preventDefault();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
    const action = KEY_ACTION[event.code];
    if (action) this.release(action);
  };

  private readonly onCanvasPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      const action = MOUSE_ACTION[event.button];
      if (action) {
        this.buttonPointers.set(event.pointerId, action);
        this.press(action);
      }
      return;
    }
    // Touch: the left half drives a floating stick, the right half drags the view.
    if (event.clientX < window.innerWidth / 2) {
      this.sticks.set(event.pointerId, {
        originX: event.clientX,
        originY: event.clientY,
        x: event.clientX,
        y: event.clientY,
      });
    } else {
      this.lookPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const stick = this.sticks.get(event.pointerId);
    if (stick) {
      stick.x = event.clientX;
      stick.y = event.clientY;
    }
    const last = this.lookPointers.get(event.pointerId);
    if (last) {
      this.look = {
        x: this.look.x + (event.clientX - last.x),
        y: this.look.y + (event.clientY - last.y),
      };
      last.x = event.clientX;
      last.y = event.clientY;
    }
  };

  private readonly onPointerEnd = (event: PointerEvent): void => {
    this.sticks.delete(event.pointerId);
    this.lookPointers.delete(event.pointerId);
    const action = this.buttonPointers.get(event.pointerId);
    if (action) {
      this.buttonPointers.delete(event.pointerId);
      this.release(action);
    }
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (document.pointerLockElement === this.canvas) {
      this.look = { x: this.look.x + event.movementX, y: this.look.y + event.movementY };
    }
  };

  private readonly requestPointerLock = (): void => {
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  };

  private listen<E extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: E) => void,
  ): void {
    const listener = handler as unknown as EventListener;
    target.addEventListener(type, listener);
    this.cleanup.push(() => target.removeEventListener(type, listener));
  }
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}
