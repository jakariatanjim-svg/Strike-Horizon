import * as THREE from 'three';
import { box } from '../core/geometry';
import type { InputManager } from '../core/input';
import type { Simulation } from '../core/loop';
import { COMBAT_TEMP, MATCH_TEMP, RESPAWN } from '../data/config';
import { GUNS, findGun, type GunDef } from '../data/guns';
import { sellValue } from '../data/prices';
import { createEventTracker, dueEvents, type EventTracker } from '../events/events';
import { buyGun, settleMatchLoot } from '../merchant/merchant';
import { buildGunModel } from '../render/gunModel';
import type { SaveData } from '../save/format';
import { writeSave } from '../save/store';
import { takaLabel } from '../ui/taka';
import { WeaponState } from '../weapons/weaponState';
import { buildArena, isBlocked, moveWithCollision, type Arena, type Block } from './arena';
import { nearestTarget, shotDirection, type Target, type Vec3 } from './combat';
import { spawnLootBoxes, tryPickup, type LootBox } from './loot';
import { LootBoxView } from './lootView';
import {
  createMatch,
  killParticipant,
  timeLeft,
  updateMatch,
  type GroundPoint,
  type MatchParticipant,
  type MatchState,
} from './match';
import { MerchantPanel, el } from './merchantPanel';

/**
 * The solo match in 3D. It owns its own scene and camera, and reads the plain
 * match state from match.ts. The save changes only when the player leaves
 * through the merchant or the quit button.
 */

export interface MatchGameOptions {
  renderer: THREE.WebGLRenderer;
  input: InputManager;
  /** Element that holds the match HUD. */
  hud: HTMLElement;
  /** Element that holds the merchant panel. */
  panelRoot: HTMLElement;
  save: SaveData;
  /** One entry per solo slot: the local player's id, or null for a bot. */
  lineup: readonly (string | null)[];
  localPlayerId: string;
  /** Called once the loot is settled and the save is written. */
  onExit(save: SaveData, summary: string): void;
}

/** Upright person size used for shots. Bots and the player share it. */
const PERSON_HEIGHT = 1.9;
const PERSON_RADIUS = COMBAT_TEMP.playerRadius;
const BOT_EYE_HEIGHT = 1.5;
const BASE_FOV = 72;
/** Daylight sky, also used as the fog colour so distant walls fade into it. */
const SKY_COLOR = 0x9fbed3;
const AIM_FOV = 50;
const MESSAGE_SECONDS = 3;
const HURT_SECONDS = 0.25;

/** TEMP: the player's spawn, at the far south edge, clear of cover and bots. */
const PLAYER_SPAWN: GroundPoint = { x: 0, z: -34 };

/** TEMP: bots start around these anchor points. A first layout, not a map design. */
const BOT_ANCHORS: readonly GroundPoint[] = [
  { x: -12, z: 0 },
  { x: 12, z: 0 },
  { x: 0, z: -12 },
  { x: 0, z: 12 },
];

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A simple bot figure built from boxes and a sphere. */
export function buildBotView(): THREE.Group {
  const group = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0x5a3b35, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc7a07c, roughness: 0.7 });
  const legs = new THREE.Mesh(box(0.42, 0.9, 0.32), cloth);
  legs.position.y = 0.45;
  const torso = new THREE.Mesh(box(0.55, 0.72, 0.32), cloth);
  torso.position.y = 1.26;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), skin);
  head.position.y = 1.78;
  for (const part of [legs, torso, head]) {
    part.castShadow = true;
    group.add(part);
  }
  return group;
}

/** Moves a loot point outward until it is clear of every block. */
function pushOutside(point: GroundPoint, blocks: readonly Block[]): void {
  const distance = Math.hypot(point.x, point.z) || 1;
  const ux = point.x / distance;
  const uz = point.z / distance;
  for (let step = 0; step < 60 && isBlocked(point.x, point.z, 0.5, blocks); step += 1) {
    point.x += ux * 0.5;
    point.z += uz * 0.5;
  }
}

export class MatchGame implements Simulation {
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 200);
  private readonly arena: Arena;
  private readonly match: MatchState;
  private readonly localSlot: number;
  private readonly player: MatchParticipant;
  private readonly bots: MatchParticipant[];
  private readonly botViews = new Map<number, THREE.Group>();
  private readonly botHp = new Map<number, number>();
  private readonly cooldowns = new Map<number, number>();
  private readonly aliveBefore = new Map<number, boolean>();
  private readonly loot: LootBox[];
  private readonly lootView: LootBoxView;
  private readonly lootGuns: string[] = [];
  private readonly events: EventTracker = createEventTracker();
  private readonly gunRoot = new THREE.Group();
  private readonly panel: MerchantPanel;
  private readonly statusLine: HTMLElement;
  private readonly vitalsLine: HTMLElement;
  private readonly messageLine: HTMLElement;
  private readonly quitButton: HTMLButtonElement;
  private readonly gun: GunDef;
  private weapon: WeaponState;
  private save: SaveData;
  private yaw = 0;
  private pitch = 0;
  private aim = 0;
  private hp: number = COMBAT_TEMP.playerHp;
  private kills = 0;
  private message = '';
  private messageLeft = 0;
  private hurtLeft = 0;
  private dismissed = false;
  private settled = false;
  private lastEvent = '';
  private hudKey = '';

  constructor(private readonly options: MatchGameOptions) {
    const { renderer, hud, panelRoot } = options;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(SKY_COLOR);
    this.scene.fog = new THREE.Fog(SKY_COLOR, 70, 170);
    renderer.toneMappingExposure = 1.25;
    this.addLights();
    this.arena = buildArena(this.scene);

    this.match = createMatch('solo', options.lineup);
    this.localSlot = options.lineup.indexOf(options.localPlayerId);
    if (this.localSlot < 0) throw new Error('The local player is not in the lineup');
    const player = this.match.participants.find((entry) => entry.slot === this.localSlot);
    if (!player) throw new Error('The local player has no match slot');
    this.player = player;
    this.player.spawn = { ...PLAYER_SPAWN };
    this.player.position = { ...PLAYER_SPAWN };

    this.bots = this.match.participants.filter((entry) => entry.isBot);
    this.bots.forEach((bot, index) => {
      const anchor = BOT_ANCHORS[index % BOT_ANCHORS.length];
      const ring = Math.floor(index / BOT_ANCHORS.length);
      const angle = index * 2.1;
      const radius = 1.5 + (ring % 2) * 0.8;
      const spot = { x: anchor.x + Math.cos(angle) * radius, z: anchor.z + Math.sin(angle) * radius };
      bot.spawn = { ...spot };
      bot.position = { ...spot };
      this.botHp.set(bot.slot, COMBAT_TEMP.botHp);
      const view = buildBotView();
      view.position.set(spot.x, 0, spot.z);
      this.scene.add(view);
      this.botViews.set(bot.slot, view);
    });
    for (const entry of this.match.participants) this.aliveBefore.set(entry.slot, true);

    this.loot = spawnLootBoxes('solo');
    for (const lootBox of this.loot) pushOutside(lootBox.position, this.arena.blocks);
    this.lootView = new LootBoxView();
    this.lootView.sync(this.loot);
    this.scene.add(this.lootView.group);

    this.save = options.save;
    const loadout = options.save.loadout;
    const gun = findGun(loadout.primary ?? loadout.secondary ?? loadout.pistol);
    if (!gun) throw new Error('The loadout holds an unknown weapon');
    this.gun = gun;
    this.weapon = new WeaponState(gun);
    const model = buildGunModel(gun);
    model.rotation.y = Math.PI / 2;
    this.gunRoot.add(model);
    this.gunRoot.position.set(0.24, -0.22, -0.45);
    this.camera.add(this.gunRoot);
    this.scene.add(this.camera);

    this.statusLine = el('div', 'hud-status');
    this.vitalsLine = el('div', 'hud-vitals');
    this.messageLine = el('div', 'hud-message');
    this.quitButton = el('button', 'match-quit', 'Quit (sells all loot)');
    this.quitButton.type = 'button';
    this.quitButton.addEventListener('click', this.onQuit);
    hud.replaceChildren(el('div', 'crosshair'), this.statusLine, this.vitalsLine, this.messageLine, this.quitButton);

    this.panel = new MerchantPanel(panelRoot);
  }

  private readonly onQuit = (): void => {
    void this.settle([]);
  };

  update(step: number): void {
    const { input } = this.options;
    const look = input.takeLook();
    if (this.panel.isOpen) {
      input.endStep();
      return;
    }

    this.yaw -= look.x * COMBAT_TEMP.lookRadiansPerPixel;
    this.pitch = clamp(
      this.pitch - look.y * COMBAT_TEMP.lookRadiansPerPixel,
      -COMBAT_TEMP.pitchLimit,
      COMBAT_TEMP.pitchLimit,
    );

    updateMatch(this.match, step);
    if (this.match.phase === 'running') {
      for (const event of dueEvents(this.events, this.match.elapsedSeconds)) this.lastEvent = event.label;
    }
    this.handleRespawns();

    if (this.match.phase === 'running' && this.player.alive) {
      this.movePlayer(step);
      if (input.wasPressed('reload')) this.weapon.reload(this.match.elapsedSeconds);
      if (input.isHeld('fire')) this.fire();
      this.pickupLoot();
      this.stepBots(step);
      this.checkExtraction();
    }

    this.weapon.update(this.match.elapsedSeconds, step);
    this.hurtLeft = Math.max(0, this.hurtLeft - step);
    this.messageLeft = Math.max(0, this.messageLeft - step);

    if (this.match.phase === 'ended' && !this.settled && !this.panel.isOpen) {
      this.openPanel(false, 'Time is up. Settle your loot to leave the match.');
    }
    input.endStep();
  }

  render(_alpha: number): void {
    const { renderer, input } = this.options;
    const canvas = renderer.domElement;
    const aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.aim += ((input.isHeld('aim') ? 1 : 0) - this.aim) * 0.25;
    const fov = BASE_FOV + (AIM_FOV - BASE_FOV) * this.aim;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    const recoil = this.weapon.recoilOffset;
    this.camera.position.set(this.player.position.x, COMBAT_TEMP.eyeHeight, this.player.position.z);
    this.camera.rotation.set(this.pitch + recoil.pitch, this.yaw + recoil.yaw, 0, 'YXZ');

    this.syncViews();
    this.updateHud();
    renderer.render(this.scene, this.camera);
  }

  /** Frees the match's meshes and HUD. The shared renderer stays alive. */
  dispose(): void {
    this.panel.close();
    this.quitButton.removeEventListener('click', this.onQuit);
    this.options.hud.replaceChildren();
    this.lootView.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.scene.clear();
  }

  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xdfeeff, 0x4a4032, 1.5);
    const key = new THREE.DirectionalLight(0xffe2b8, 3.0);
    key.position.set(18, 42, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -50;
    key.shadow.camera.right = 50;
    key.shadow.camera.top = 50;
    key.shadow.camera.bottom = -50;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 150;
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    const fill = new THREE.DirectionalLight(0xa9c8ff, 0.7);
    fill.position.set(-30, 20, -20);
    this.scene.add(hemisphere, key, fill);
  }

  private handleRespawns(): void {
    for (const entry of this.match.participants) {
      const wasAlive = this.aliveBefore.get(entry.slot) ?? true;
      if (!wasAlive && entry.alive) {
        if (entry === this.player) {
          this.hp = COMBAT_TEMP.playerHp;
          this.weapon = new WeaponState(this.gun);
          this.say('Back in the fight.');
        } else {
          this.botHp.set(entry.slot, COMBAT_TEMP.botHp);
        }
      }
      this.aliveBefore.set(entry.slot, entry.alive);
    }
  }

  private movePlayer(step: number): void {
    const move = this.options.input.move();
    const speed = COMBAT_TEMP.playerSpeed * step;
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const dx = (rightX * move.x + forwardX * move.y) * speed;
    const dz = (rightZ * move.x + forwardZ * move.y) * speed;
    const next = moveWithCollision(
      this.player.position.x,
      this.player.position.z,
      dx,
      dz,
      PERSON_RADIUS,
      this.arena.blocks,
    );
    this.player.position.x = next.x;
    this.player.position.z = next.z;
  }

  private liveBotTargets(): Target[] {
    return this.bots
      .filter((bot) => bot.alive)
      .map((bot) => ({ id: String(bot.slot), x: bot.position.x, z: bot.position.z }));
  }

  private fire(): void {
    const shots = this.weapon.fireDue(this.match.elapsedSeconds);
    if (shots.length === 0) return;
    const origin: Vec3 = { x: this.player.position.x, y: COMBAT_TEMP.eyeHeight, z: this.player.position.z };
    const targets = this.liveBotTargets();
    for (const shot of shots) {
      for (const pellet of shot.pellets) {
        const dir = shotDirection(this.yaw, this.pitch, pellet);
        const hit = nearestTarget(origin, dir, shot.rangeMeters, this.arena.blocks, targets, PERSON_RADIUS, PERSON_HEIGHT);
        if (hit !== null) this.hurtBot(Number(hit), shot.damage);
      }
    }
  }

  private hurtBot(slot: number, damage: number): void {
    const bot = this.bots.find((entry) => entry.slot === slot);
    if (!bot || !bot.alive) return;
    const left = (this.botHp.get(slot) ?? COMBAT_TEMP.botHp) - damage;
    this.botHp.set(slot, left);
    if (left > 0) return;
    killParticipant(this.match, slot);
    this.kills += 1;
    this.say('Bot down.');
  }

  private hurtPlayer(damage: number): void {
    if (!this.player.alive) return;
    this.hp = Math.max(0, this.hp - damage);
    this.hurtLeft = HURT_SECONDS;
    if (this.hp > 0) return;
    killParticipant(this.match, this.localSlot);
    this.say(
      this.player.respawnAtSeconds !== null
        ? `You were shot. Back in ${RESPAWN.delaySeconds} s.`
        : 'You were shot. No respawn in the last part of the match.',
    );
  }

  private pickupLoot(): void {
    const box = tryPickup(this.loot, this.player.position, this.localSlot);
    if (!box) return;
    // TEMP: loot contents are not settled, so a box gives a random gun from the catalogue.
    const gun = GUNS[Math.floor(Math.random() * GUNS.length)];
    box.content = gun.id;
    this.lootGuns.push(gun.id);
    this.say(`Found ${gun.name}.`);
  }

  /** Whether a bot has a clear line to the player, within its sight range. */
  private canSee(bot: MatchParticipant): boolean {
    const dx = this.player.position.x - bot.position.x;
    const dz = this.player.position.z - bot.position.z;
    const dy = COMBAT_TEMP.eyeHeight - BOT_EYE_HEIGHT;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return true;
    const hit = nearestTarget(
      { x: bot.position.x, y: BOT_EYE_HEIGHT, z: bot.position.z },
      { x: dx / length, y: dy / length, z: dz / length },
      length,
      this.arena.blocks,
      [{ id: 'player', x: this.player.position.x, z: this.player.position.z }],
      PERSON_RADIUS,
      PERSON_HEIGHT,
    );
    return hit === 'player';
  }

  private stepBots(step: number): void {
    const blocks = this.arena.blocks;
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const dx = this.player.position.x - bot.position.x;
      const dz = this.player.position.z - bot.position.z;
      const dist = Math.hypot(dx, dz);
      const sees = dist <= COMBAT_TEMP.botSightMeters && this.canSee(bot);

      let moveX = 0;
      let moveZ = 0;
      if (dist > 0.001) {
        if (sees && dist <= COMBAT_TEMP.botEngageMeters) {
          // Hold range and strafe, to one side per bot.
          const side = bot.slot % 2 === 0 ? 1 : -1;
          moveX = (-dz / dist) * side * 0.6;
          moveZ = (dx / dist) * side * 0.6;
        } else {
          moveX = dx / dist;
          moveZ = dz / dist;
        }
      }
      const next = moveWithCollision(
        bot.position.x,
        bot.position.z,
        moveX * COMBAT_TEMP.botSpeed * step,
        moveZ * COMBAT_TEMP.botSpeed * step,
        PERSON_RADIUS,
        blocks,
      );
      bot.position.x = next.x;
      bot.position.z = next.z;

      const cooldown = (this.cooldowns.get(bot.slot) ?? 0) - step;
      if (sees && cooldown <= 0) {
        this.cooldowns.set(bot.slot, COMBAT_TEMP.botFireSeconds);
        if (Math.random() < COMBAT_TEMP.botHitChance) this.hurtPlayer(COMBAT_TEMP.botDamage);
      } else {
        this.cooldowns.set(bot.slot, cooldown);
      }
    }
  }

  private checkExtraction(): void {
    const zone = this.arena.extraction;
    const inside = Math.hypot(this.player.position.x - zone.x, this.player.position.z - zone.z) <= zone.radius;
    if (!inside) {
      this.dismissed = false;
      return;
    }
    if (this.dismissed || this.match.elapsedSeconds < MATCH_TEMP.extractionLockSeconds) return;
    this.openPanel(true, 'Extraction zone. Sell your loot, buy guns, then leave.');
  }

  private openPanel(canClose: boolean, note: string): void {
    this.panel.open(this.save, this.lootGuns, canClose, note, {
      onBuy: (gunId) => this.buy(gunId),
      onLeave: (keep) => {
        void this.settle(keep);
      },
      onClose: () => {
        this.dismissed = true;
      },
    });
  }

  private buy(gunId: string): void {
    const gun = findGun(gunId);
    try {
      this.save = buyGun(this.save, gunId);
      this.panel.refresh(this.save);
      this.panel.setMessage(`Bought ${gun ? gun.name : gunId}.`);
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'Purchase failed.');
    }
  }

  /** Sells the loot not kept, writes the save, and hands control back. */
  private async settle(keep: readonly string[]): Promise<void> {
    if (this.settled) return;
    let next: SaveData;
    try {
      next = settleMatchLoot(this.save, this.lootGuns, keep);
    } catch (error) {
      this.fail(error instanceof Error ? error.message : 'Settling failed.');
      return;
    }
    const soldValue = this.lootGuns
      .filter((id) => !keep.includes(id))
      .reduce((total, id) => total + sellValue(id), 0);
    try {
      await writeSave(next);
    } catch (error) {
      this.fail(`Could not save: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    }
    this.settled = true;
    this.panel.close();
    const summary = `Match over. Kills ${this.kills}. Sold for ${takaLabel(soldValue)}. Kept ${keep.length}.`;
    this.options.onExit(next, summary);
  }

  private syncViews(): void {
    for (const bot of this.bots) {
      const view = this.botViews.get(bot.slot);
      if (!view) continue;
      view.visible = bot.alive;
      view.position.set(bot.position.x, 0, bot.position.z);
      view.rotation.y = Math.atan2(this.player.position.x - bot.position.x, this.player.position.z - bot.position.z);
    }
    this.lootView.sync(this.loot);
  }

  private updateHud(): void {
    const elapsed = this.match.elapsedSeconds;
    const remaining = this.loot.filter((lootBox) => !lootBox.collected).length;
    const lock = Math.max(0, MATCH_TEMP.extractionLockSeconds - elapsed);
    const extraction = lock > 0 ? `Extraction in ${Math.ceil(lock)} s` : 'Extraction open';
    const event = this.lastEvent ? ` · ${this.lastEvent}` : '';
    const status = `${clock(timeLeft(this.match))} · Loot ${remaining} · ${extraction} · Kills ${this.kills} · ${takaLabel(this.save.taka)}${event}`;

    let vitals: string;
    if (this.match.phase === 'ended') {
      vitals = 'Match ended';
    } else if (this.player.alive) {
      const reloading = this.weapon.reloading ? ' (reloading)' : '';
      vitals = `HP ${this.hp} · ${this.gun.name} · ${this.weapon.ammoLeft}${reloading}`;
    } else {
      const due = this.player.respawnAtSeconds;
      vitals = due === null ? 'Down for the rest of the match' : `Down · back in ${clock(due - elapsed)}`;
    }
    const message = this.messageLeft > 0 ? this.message : '';
    const hurt = this.hurtLeft > 0;
    const key = `${status}|${vitals}|${message}|${hurt}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.statusLine.textContent = status;
    this.vitalsLine.textContent = vitals;
    this.vitalsLine.classList.toggle('hurt', hurt);
    this.messageLine.textContent = message;
  }

  private say(text: string): void {
    this.message = text;
    this.messageLeft = MESSAGE_SECONDS;
  }

  /** Shows a problem in the merchant panel when it is open, otherwise on the HUD. */
  private fail(text: string): void {
    if (this.panel.isOpen) this.panel.setMessage(text);
    else this.say(text);
  }
}
