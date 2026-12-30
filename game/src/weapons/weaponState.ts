import { statsFor, type GunDef, type WeaponStats } from '../data/guns';

export interface Pellet {
  yaw: number;
  pitch: number;
}

export interface Shot {
  /** Damage per pellet. */
  damage: number;
  rangeMeters: number;
  pellets: Pellet[];
}

/** Seconds without firing before the recoil starts to recover. */
const RECOVERY_DELAY = 0.35;
/** Exponential recovery speed, per second, once recovery has started. */
const RECOVERY_RATE = 8;
/** The first shot of a burst is tighter, so single taps land where aimed. */
const FIRST_SHOT_SPREAD = 0.25;

/**
 * Ammo, reload, fire timing and recoil for one weapon. Logic only, with no
 * rendering in it, so the same code runs in the game and in any tool.
 */
export class WeaponState {
  readonly stats: WeaponStats;
  private ammo: number;
  private reloadEndsAt: number | null = null;
  private nextShotAt = 0;
  private lastShotAt = -Infinity;
  private kickPitch = 0;
  private kickYaw = 0;

  constructor(
    readonly gun: GunDef,
    private readonly random: () => number = Math.random,
  ) {
    this.stats = statsFor(gun);
    this.ammo = this.stats.magazine;
  }

  get ammoLeft(): number {
    return this.ammo;
  }

  get reloading(): boolean {
    return this.reloadEndsAt !== null;
  }

  /**
   * Every shot whose time has come by `now`. The clock is scheduled, not reset on each
   * call, so a low frame rate does not slow the gun down.
   */
  fireDue(now: number): Shot[] {
    const shots: Shot[] = [];
    if (this.reloading) return shots;

    const interval = 60 / this.stats.fireRate;
    // After an idle gap, shots do not pile up. The gun fires from now.
    if (this.nextShotAt < now - interval) this.nextShotAt = now;

    while (this.nextShotAt <= now && this.ammo > 0) {
      const firstOfBurst = this.nextShotAt - this.lastShotAt > interval * 2;
      shots.push(this.shoot(firstOfBurst));
      this.nextShotAt += interval;
    }
    return shots;
  }

  /** Starts a reload. Returns false when there is nothing to reload. */
  reload(now: number): boolean {
    if (this.reloading || this.ammo >= this.stats.magazine || this.stats.reloadSeconds === 0) {
      return false;
    }
    this.reloadEndsAt = now + this.stats.reloadSeconds;
    return true;
  }

  /** Call once per simulation step with the game clock and the step length. */
  update(now: number, dt: number): void {
    if (this.reloadEndsAt !== null && now >= this.reloadEndsAt) {
      this.ammo = this.stats.magazine;
      this.reloadEndsAt = null;
    }
    if (now - this.lastShotAt > RECOVERY_DELAY) {
      const keep = Math.exp(-RECOVERY_RATE * dt);
      this.kickPitch = settle(this.kickPitch * keep);
      this.kickYaw = settle(this.kickYaw * keep);
    }
  }

  /**
   * The aim offset caused by recoil. It is kept apart from the player's look angle,
   * so the recoil recovers on its own and never fights the player's aim.
   */
  get recoilOffset(): Pellet {
    return { yaw: this.kickYaw, pitch: this.kickPitch };
  }

  private shoot(firstOfBurst: boolean): Shot {
    const { stats } = this;
    this.ammo -= 1;
    this.lastShotAt = this.nextShotAt;
    this.kickPitch += stats.recoil;
    this.kickYaw += (this.random() - 0.5) * stats.recoil * 0.5;

    const pellets: Pellet[] = [];
    for (let index = 0; index < stats.pellets; index += 1) {
      pellets.push(this.sampleSpread(firstOfBurst ? FIRST_SHOT_SPREAD : 1));
    }
    return { damage: stats.damage, rangeMeters: stats.rangeMeters, pellets };
  }

  /** A random point on a disc, so spread is round and not square. */
  private sampleSpread(factor: number): Pellet {
    const spread = this.stats.spread * factor;
    if (spread === 0) return { yaw: 0, pitch: 0 };
    const radius = Math.sqrt(this.random()) * spread;
    const angle = this.random() * Math.PI * 2;
    return { yaw: radius * Math.cos(angle), pitch: radius * Math.sin(angle) };
  }
}

/** Snaps tiny leftovers to zero, so the offset does not drift forever. */
function settle(value: number): number {
  return Math.abs(value) < 1e-5 ? 0 : value;
}
