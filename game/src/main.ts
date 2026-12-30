import * as THREE from 'three';
import { ActionBuffer } from './core/actions';
import { loadProfile } from './friends/store';
import { InputManager } from './core/input';
import { GameLoop, type Simulation } from './core/loop';
import { createViewport } from './core/renderer';
import { MERCHANT_PRICE_TAKA } from './data/config';
import { CATEGORY_LABEL, GUNS, findGun, type Category, type GunDef } from './data/guns';
import { buildGunModel } from './render/gunModel';
import { loadSave, type LoadResult } from './save/store';
import { drawTakaIcon, formatTaka } from './ui/taka';
import { createMatch, timeLeft, updateMatch, type MatchState } from './match/match';
import { spawnLootBoxes, tryPickup, type LootBox } from './match/loot';
import { LootBoxView } from './match/lootView';
import { createEventTracker, dueEvents, type EventTracker } from './events/events';
import { Session } from './online/session';
import { createParty, start as startParty } from './party/party';
import { mountLobby } from './ui/lobby';
import { WeaponState } from './weapons/weaponState';

/**
 * Gun viewer: one weapon at a time, turned with drag or the look input, fired and
 * reloaded from the same WeaponState the match will use. It shows the TAKA balance
 * from the save, and it never writes the save.
 */

const CATEGORY_ORDER: readonly Category[] = ['assault', 'smg', 'shotgun', 'sniper', 'marksman', 'lmg', 'pistol', 'melee'];

/** TEMP: radians of turn per pixel of drag. */
const LOOK_RADIANS_PER_PIXEL = 0.006;
const PITCH_LIMIT = 1.2;
/** TEMP: how long the muzzle flash stays on, in seconds. */
const FLASH_SECONDS = 0.05;

class GunViewer implements Simulation {
  readonly scene = new THREE.Scene();
  private readonly pivot = new THREE.Group();
  private readonly recoil = new THREE.Group();
  private readonly buffer = new ActionBuffer();
  private model: THREE.Group | null = null;
  private flash: THREE.Mesh | null = null;
  private weapon: WeaponState | null = null;
  private gun: GunDef | null = null;
  private balance = 0;
  private saveStatus = 'Save: loading';
  private time = 0;
  private flashLeft = 0;
  private hudKey = '';

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly input: InputManager,
    private readonly hud: HTMLElement,
  ) {
    this.scene.background = new THREE.Color(0x0b0f14);
    this.addLights();
    this.addGround();
    this.pivot.add(this.recoil);
    this.scene.add(this.pivot);
  }

  setGun(gun: GunDef): void {
    if (this.model) {
      this.recoil.remove(this.model);
      disposeTree(this.model);
    }
    const model = buildGunModel(gun);
    // Centre the gun on the pivot, and find where the muzzle is.
    const box = new THREE.Box3().setFromObject(model);
    const centre = box.getCenter(new THREE.Vector3());
    model.position.copy(centre).negate();
    const flash = this.makeFlash();
    flash.position.set(box.max.x, 0, 0);
    model.add(flash);

    this.recoil.add(model);
    this.model = model;
    this.flash = flash;
    this.gun = gun;
    this.weapon = new WeaponState(gun);
    this.camera.position.set(0, 0.2, Math.max(1, gun.model.length * 1.9));
    this.camera.lookAt(0, 0, 0);
    this.hudKey = '';
  }

  setSaveResult(result: LoadResult): void {
    this.balance = result.data.taka;
    if (result.fresh) this.saveStatus = 'Save: new player';
    else if (result.recoveredFromBackup) this.saveStatus = 'Save: restored from backup';
    else this.saveStatus = 'Save: loaded';
    this.hudKey = '';
  }

  setSaveError(message: string): void {
    this.saveStatus = `Save: ${message}`;
    this.hudKey = '';
  }

  update(step: number): void {
    this.time += step;

    const look = this.input.takeLook();
    this.pivot.rotation.y += look.x * LOOK_RADIANS_PER_PIXEL;
    this.pivot.rotation.x = clamp(this.pivot.rotation.x + look.y * LOOK_RADIANS_PER_PIXEL, -PITCH_LIMIT, PITCH_LIMIT);

    if (this.input.wasPressed('reload')) this.buffer.press('reload', this.time);
    if (this.buffer.consume('reload', this.time)) this.weapon?.reload(this.time);

    if (this.weapon && this.input.isHeld('fire')) {
      if (this.weapon.fireDue(this.time).length > 0) this.flashLeft = FLASH_SECONDS;
    }

    if (this.weapon) {
      this.weapon.update(this.time, step);
      const offset = this.weapon.recoilOffset;
      this.recoil.rotation.set(0, offset.yaw, offset.pitch);
    }

    this.flashLeft = Math.max(0, this.flashLeft - step);
    if (this.flash) {
      this.flash.visible = this.flashLeft > 0;
    }

    this.input.endStep();
  }

  render(): void {
    this.updateHud();
    this.renderer.render(this.scene, this.camera);
  }

  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xdde7f0, 0x1a1f26, 0.9);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1.5, 2, 2);
    const fill = new THREE.DirectionalLight(0x8fb4ff, 0.8);
    fill.position.set(-2, 1, 1);
    const rim = new THREE.DirectionalLight(0xffe0b0, 1.0);
    rim.position.set(0, 1, -2);
    this.scene.add(hemisphere, key, fill, rim);
  }

  private addGround(): void {
    const geometry = new THREE.CircleGeometry(1.2, 48);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: 0x1b222b, roughness: 0.95, metalness: 0 });
    const ground = new THREE.Mesh(geometry, material);
    ground.position.y = -0.25;
    this.scene.add(ground);
  }

  private makeFlash(): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(0.035, 10, 8);
    const material = new THREE.MeshBasicMaterial({ color: 0xffd37a });
    const flash = new THREE.Mesh(geometry, material);
    flash.visible = false;
    return flash;
  }

  private updateHud(): void {
    if (!this.gun || !this.weapon) return;
    const ammo = this.weapon.ammoLeft;
    const state = this.weapon.reloading ? 'reloading' : 'ready';
    const key = `${this.gun.id}|${ammo}|${state}|${this.balance}|${this.saveStatus}`;
    if (key === this.hudKey) return;
    this.hudKey = key;

    const { stats } = this.weapon;
    const magazineText = Number.isFinite(stats.magazine)
      ? `${ammo} / ${stats.magazine}${this.weapon.reloading ? ' (reloading)' : ''}`
      : 'Melee: no ammo';
    const price = MERCHANT_PRICE_TAKA[this.gun.category];

    this.hud.replaceChildren();
    this.hud.append(
      line(this.gun.name, 'title'),
      line(`${CATEGORY_LABEL[this.gun.category]} · ${magazineText}`),
      priceLine(price),
      balanceLine(this.balance),
      line(this.saveStatus, 'muted'),
    );
  }
}

function takaRow(amount: number, label: string, kind: string): HTMLElement {
  const row = document.createElement('div');
  row.className = `hud-line ${kind}`.trim();
  row.append(drawTakaIcon({ height: 16, pixelRatio: window.devicePixelRatio || 1 }));
  row.append(` ${label}${formatTaka(amount)}`);
  return row;
}

function priceLine(price: number | undefined): HTMLElement {
  if (price === undefined) return line('Not sold at the merchant');
  return takaRow(price, 'Merchant: ', '');
}

function balanceLine(balance: number): HTMLElement {
  return takaRow(balance, 'Balance: ', 'balance');
}

function line(text: string, kind = ''): HTMLElement {
  const row = document.createElement('div');
  row.className = `hud-line ${kind}`.trim();
  row.textContent = text;
  return row;
}

function disposeTree(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
  });
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in index.html`);
  return element as T;
}

function start(): void {
  const canvas = required<HTMLCanvasElement>('game');
  const hud = required<HTMLElement>('hud');
  const select = required<HTMLSelectElement>('gun-select');
  const fireButton = required<HTMLButtonElement>('fire-button');
  const reloadButton = required<HTMLButtonElement>('reload-button');
  const lobbyButton = required<HTMLButtonElement>('lobby-button');
  const soloButton = required<HTMLButtonElement>('solo-button');
  const matchHud = required<HTMLElement>('match-hud');
  const lobby = required<HTMLElement>('lobby');

  const viewport = createViewport(canvas);
  const input = new InputManager(canvas);
  const viewer = new GunViewer(viewport.renderer, viewport.camera, input, hud);

  CATEGORY_ORDER.forEach((category) => {
    const group = document.createElement('optgroup');
    group.label = CATEGORY_LABEL[category];
    GUNS.filter((gun) => gun.category === category).forEach((gun) => {
      const option = document.createElement('option');
      option.value = gun.id;
      option.textContent = gun.name;
      group.append(option);
    });
    select.append(group);
  });
  select.addEventListener('change', () => {
    const gun = findGun(select.value);
    if (gun) viewer.setGun(gun);
  });
  viewer.setGun(GUNS[0]);
  select.value = GUNS[0].id;

  input.bindTouchButton(fireButton, 'fire');
  input.bindTouchButton(reloadButton, 'reload');

  // The save is read only. The viewer shows the balance and never writes to it.
  loadSave()
    .then((result) => viewer.setSaveResult(result))
    .catch((error: unknown) => viewer.setSaveError(error instanceof Error ? error.message : 'unreadable'));

  // The lobby is the first screen. The gun viewer is one click away.
  let redraw: () => void = () => undefined;
  const session = new Session(loadProfile(), () => redraw());
  const showLobby = (visible: boolean): void => {
    lobby.hidden = !visible;
  };
  redraw = mountLobby(lobby, session, { openViewer: () => showLobby(false) });
  lobbyButton.addEventListener('click', () => showLobby(true));

  // Solo is offline: the local player plus bots fill the sixteen slots, and
  // the whole flow runs here without any network. Clicking again restarts it.
  let match: MatchState | null = null;
  let loot: LootBox[] = [];
  let lootView: LootBoxView | null = null;
  let localSlot = 0;
  let matchHudKey = '';
  let events: EventTracker = createEventTracker();
  let lastEvent = '';

  const startSoloMatch = (): void => {
    const profile = loadProfile();
    const outcome = startParty(createParty('', 'solo', profile));
    if (!outcome.ok || !outcome.state.lineup) return;
    match = createMatch('solo', outcome.state.lineup);
    localSlot = outcome.state.lineup.indexOf(profile.id);
    loot = spawnLootBoxes('solo');
    if (lootView) {
      viewer.scene.remove(lootView.group);
      lootView.dispose();
    }
    lootView = new LootBoxView();
    lootView.sync(loot);
    viewer.scene.add(lootView.group);
    matchHudKey = '';
    events = createEventTracker();
    lastEvent = '';
    showLobby(false);
  };
  soloButton.addEventListener('click', startSoloMatch);

  const updateMatchHud = (): void => {
    if (!match) {
      matchHud.textContent = '';
      return;
    }
    const remaining = loot.filter((lootBox) => !lootBox.collected).length;
    const key = `${match.phase}|${Math.ceil(timeLeft(match))}|${remaining}|${lastEvent}`;
    if (key === matchHudKey) return;
    matchHudKey = key;
    if (match.phase === 'ended') {
      matchHud.textContent = 'Match ended';
      return;
    }
    const seconds = Math.ceil(timeLeft(match));
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const eventText = lastEvent ? ` · ${lastEvent}` : '';
    matchHud.textContent = `Solo match · ${clock} · Loot ${remaining}${eventText}`;
  };

  const loop = new GameLoop(viewport.renderer, {
    update: (step) => {
      viewer.update(step);
      if (!match) return;
      updateMatch(match, step);
      for (const event of dueEvents(events, match.elapsedSeconds)) lastEvent = event.label;
      const me = match.participants.find((participant) => participant.slot === localSlot);
      if (me && match.phase === 'running') {
        tryPickup(loot, me.position, me.slot);
        lootView?.sync(loot);
      }
    },
    render: () => {
      viewer.render();
      updateMatchHud();
    },
  });
  loop.start();

  window.addEventListener('pagehide', () => {
    loop.stop();
    input.dispose();
    viewport.dispose();
  });
}

start();
