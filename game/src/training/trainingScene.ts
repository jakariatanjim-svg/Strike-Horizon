import * as THREE from 'three';
import type { Block } from '../match/arena';
import { moveWithCollision } from '../match/arena';
import { nearestTarget, shotDirection, type Target, type Vec3 } from '../match/combat';
import { buildBotView } from '../match/matchScene';
import { el } from '../match/merchantPanel';
import type { InputManager } from '../core/input';
import type { Simulation } from '../core/loop';
import { box } from '../core/geometry';
import { COMBAT_TEMP } from '../data/config';
import { findGun, type GunDef } from '../data/guns';
import { buildGunModel } from '../render/gunModel';
import type { SaveData } from '../save/format';
import { WeaponState } from '../weapons/weaponState';
import { createTraining, hitDummy, updateTraining, type TrainingState } from './training';
import { groundTexture, panelTexture } from '../render/textures';

/**
 * The training range in 3D. Fixed dummies, no match clock, no loot and no save
 * writes. The player picks a weapon from the loadout, and the range never
 * changes the save.
 */

export interface TrainingOptions {
  renderer: THREE.WebGLRenderer;
  input: InputManager;
  hud: HTMLElement;
  save: SaveData;
  onExit(): void;
}

const BASE_FOV = 72;
const AIM_FOV = 50;
const PERSON_HEIGHT = 1.9;
const PERSON_RADIUS = COMBAT_TEMP.playerRadius;
const RANGE_HALF_WIDTH = 12;
const RANGE_BACK = -22;
const RANGE_FRONT = 10;
const PLAYER_START = { x: 0, z: 8 };

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

export class TrainingGame implements Simulation {
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 200);
  private readonly gunRoot = new THREE.Group();
  private readonly blocks: Block[] = [
    { minX: -RANGE_HALF_WIDTH, maxX: RANGE_HALF_WIDTH, minZ: RANGE_BACK, maxZ: RANGE_BACK + 1, height: 3 },
    { minX: -RANGE_HALF_WIDTH - 1, maxX: -RANGE_HALF_WIDTH, minZ: RANGE_BACK, maxZ: RANGE_FRONT, height: 3 },
    { minX: RANGE_HALF_WIDTH, maxX: RANGE_HALF_WIDTH + 1, minZ: RANGE_BACK, maxZ: RANGE_FRONT, height: 3 },
  ];
  private readonly dummyViews = new Map<number, THREE.Group>();
  private readonly statusLine: HTMLElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly quitButton: HTMLButtonElement;
  private readonly gun: GunDef;
  private weapon: WeaponState;
  private state: TrainingState = createTraining();
  private player = { ...PLAYER_START };
  private yaw = 0;
  private pitch = 0;
  private aim = 0;
  private hudKey = '';

  constructor(private readonly options: TrainingOptions) {
    const { renderer, hud, save } = options;
    this.scene.background = new THREE.Color(0x9fbed3);
    this.scene.fog = new THREE.Fog(0x9fbed3, 45, 120);
    renderer.toneMappingExposure = 1.25;
    this.addLights();
    this.buildRange();

    const loadout = save.loadout;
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
    this.resetButton = el('button', 'match-quit', 'Reset range');
    this.resetButton.type = 'button';
    this.resetButton.addEventListener('click', this.onReset);
    this.quitButton = el('button', 'match-quit', 'Back to lobby');
    this.quitButton.type = 'button';
    this.quitButton.addEventListener('click', this.onQuit);
    hud.replaceChildren(el('div', 'crosshair'), this.statusLine, this.resetButton, this.quitButton);
  }

  private readonly onReset = (): void => {
    this.state = createTraining();
    this.weapon = new WeaponState(this.gun);
  };

  private readonly onQuit = (): void => {
    this.options.onExit();
  };

  update(step: number): void {
    const { input } = this.options;
    const look = input.takeLook();
    this.yaw -= look.x * COMBAT_TEMP.lookRadiansPerPixel;
    this.pitch = clamp(this.pitch - look.y * COMBAT_TEMP.lookRadiansPerPixel, -COMBAT_TEMP.pitchLimit, COMBAT_TEMP.pitchLimit);

    const move = input.move();
    const speed = COMBAT_TEMP.playerSpeed * step;
    const dx = (Math.cos(this.yaw) * move.x - Math.sin(this.yaw) * move.y) * speed;
    const dz = (-Math.sin(this.yaw) * move.x - Math.cos(this.yaw) * move.y) * speed;
    const next = moveWithCollision(this.player.x, this.player.z, dx, dz, PERSON_RADIUS, this.blocks);
    this.player = next;

    updateTraining(this.state, step);
    if (input.wasPressed('reload')) this.weapon.reload(this.state.elapsedSeconds);
    if (input.isHeld('fire')) this.fire();
    this.weapon.update(this.state.elapsedSeconds, step);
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
    this.camera.position.set(this.player.x, COMBAT_TEMP.eyeHeight, this.player.z);
    this.camera.rotation.set(this.pitch + recoil.pitch, this.yaw + recoil.yaw, 0, 'YXZ');

    for (const dummy of this.state.dummies) {
      const view = this.dummyViews.get(dummy.id);
      if (!view) continue;
      view.visible = dummy.up;
      view.position.set(dummy.position.x, 0, dummy.position.z);
      view.rotation.y = Math.atan2(this.player.x - dummy.position.x, this.player.z - dummy.position.z);
    }
    this.updateHud();
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.options.hud.replaceChildren();
    this.resetButton.removeEventListener('click', this.onReset);
    this.quitButton.removeEventListener('click', this.onQuit);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.scene.clear();
  }

  private fire(): void {
    const shots = this.weapon.fireDue(this.state.elapsedSeconds);
    if (shots.length === 0) return;
    const origin: Vec3 = { x: this.player.x, y: COMBAT_TEMP.eyeHeight, z: this.player.z };
    for (const shot of shots) {
      for (const pellet of shot.pellets) {
        const targets: Target[] = this.state.dummies
          .filter((dummy) => dummy.up)
          .map((dummy) => ({ id: String(dummy.id), x: dummy.position.x, z: dummy.position.z }));
        const dir = shotDirection(this.yaw, this.pitch, pellet);
        const hit = nearestTarget(origin, dir, shot.rangeMeters, this.blocks, targets, PERSON_RADIUS, PERSON_HEIGHT);
        if (hit !== null) hitDummy(this.state, Number(hit));
      }
    }
  }

  private updateHud(): void {
    const ammo = `${this.weapon.ammoLeft}${this.weapon.reloading ? ' (reloading)' : ''}`;
    const status = `Training range · Hits ${this.state.hits} · ${this.gun.name} · ${ammo} · no save changes`;
    if (status === this.hudKey) return;
    this.hudKey = status;
    this.statusLine.textContent = status;
  }

  private buildRange(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(RANGE_HALF_WIDTH * 2, RANGE_FRONT - RANGE_BACK),
      new THREE.MeshStandardMaterial({ map: groundTexture(6), roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, (RANGE_FRONT + RANGE_BACK) / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);
    const wallMaterial = new THREE.MeshStandardMaterial({ map: panelTexture([74, 84, 98]), roughness: 0.85 });
    for (const block of this.blocks) {
      const mesh = new THREE.Mesh(box(block.maxX - block.minX, block.height, block.maxZ - block.minZ), wallMaterial);
      mesh.position.set((block.minX + block.maxX) / 2, block.height / 2, (block.minZ + block.maxZ) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    for (const dummy of this.state.dummies) {
      const view = buildBotView();
      view.position.set(dummy.position.x, 0, dummy.position.z);
      this.scene.add(view);
      this.dummyViews.set(dummy.id, view);
    }
  }

  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xdfeeff, 0x4a4032, 1.5);
    const key = new THREE.DirectionalLight(0xffe2b8, 3.0);
    key.position.set(10, 30, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(hemisphere, key);
  }
}
