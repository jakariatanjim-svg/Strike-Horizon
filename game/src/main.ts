import * as THREE from 'three';
import { ActionBuffer } from './core/actions';
import { loadProfile } from './friends/store';
import { InputManager } from './core/input';
import { GameLoop, type Simulation } from './core/loop';
import { createViewport } from './core/renderer';
import { MERCHANT_PRICE_TAKA } from './data/config';
import { CATEGORY_LABEL, GUNS, findGun, type Category, type GunDef } from './data/guns';
import { buildGunModel } from './render/gunModel';
import { defaultSave, type SaveData } from './save/format';
import { loadSave, writeSave, type LoadResult } from './save/store';
import { drawTakaIcon, formatTaka } from './ui/taka';
import { MatchGame } from './match/matchScene';
import { TrainingGame } from './training/trainingScene';
import { CrateView } from './ui/crateView';
import { TradeView } from './ui/tradeView';
import { Session } from './online/session';
import { createParty, start as startParty } from './party/party';
import { mountLobby } from './ui/lobby';
import { WeaponState } from './weapons/weaponState';
import type { Friend } from './friends/store';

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


interface ActiveScene extends Simulation {
  dispose(): void;
}

function start(): void {
  const canvas = required<HTMLCanvasElement>('game');
  const hud = required<HTMLElement>('hud');
  const select = required<HTMLSelectElement>('gun-select');
  const fireButton = required<HTMLButtonElement>('fire-button');
  const reloadButton = required<HTMLButtonElement>('reload-button');
  const lobbyButton = required<HTMLButtonElement>('lobby-button');
  const matchHud = required<HTMLElement>('match-hud');
  const merchant = required<HTMLElement>('merchant');
  const crateRoot = required<HTMLElement>('crate');
  const tradeRoot = required<HTMLElement>('trade');
  const viewerControls = required<HTMLElement>('viewer-controls');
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

  // The save is loaded once. Only the match, the merchant, the crate and the
  // trade write to it, and each write updates this copy. Until the load finishes
  // nothing can write, so an unread save is never overwritten.
  let currentSave: SaveData | null = null;
  loadSave()
    .then((result: LoadResult) => {
      currentSave = result.data;
      viewer.setSaveResult(result);
    })
    .catch((error: unknown) => viewer.setSaveError(error instanceof Error ? error.message : 'unreadable'));

  const persist = async (next: SaveData): Promise<void> => {
    await writeSave(next);
    currentSave = next;
  };

  // The lobby is the first screen. The gun viewer is one click away.
  let redraw: () => void = () => undefined;
  const session = new Session(loadProfile(), () => redraw());
  const showLobby = (visible: boolean): void => {
    lobby.hidden = !visible;
  };

  let active: ActiveScene | null = null;
  // The gun viewer HUD and its controls hide while a scene runs.
  const endActive = (): void => {
    if (active) active.dispose();
    active = null;
    hud.hidden = false;
    viewerControls.hidden = false;
  };
  // Dispose the old scene first: a scene clears the match HUD when it is disposed,
  // so the new scene must be built after that.
  const enterScene = (build: () => ActiveScene): void => {
    endActive();
    active = build();
    hud.hidden = true;
    viewerControls.hidden = true;
    showLobby(false);
  };
  const backToLobby = (summary: string): void => {
    endActive();
    matchHud.textContent = summary;
    showLobby(true);
  };

  const crates = new CrateView(crateRoot, {
    write: persist,
    onSaved: (save) => {
      currentSave = save;
    },
  });
  const trades = new TradeView(tradeRoot, {
    myId: loadProfile().id,
    getSave: () => currentSave ?? defaultSave(),
    send: (friendId, t, body) => session.sendTrade(friendId, t, body),
    onApplied: (save) => {
      void persist(save).catch(() => undefined);
    },
  });
  session.onTrade((env) => trades.handle(env));

  redraw = mountLobby(lobby, session, {
    openViewer: () => showLobby(false),
    startSolo: () => {
      if (!currentSave) return;
      const profile = loadProfile();
      const outcome = startParty(createParty('', 'solo', profile));
      if (!outcome.ok || !outcome.state.lineup) return;
      const save = currentSave;
      enterScene(
        () =>
          new MatchGame({
            renderer: viewport.renderer,
            input,
            hud: matchHud,
            panelRoot: merchant,
            save,
            lineup: outcome.state.lineup ?? [],
            localPlayerId: profile.id,
            onExit: (next, summary) => {
              currentSave = next;
              backToLobby(summary);
            },
          }),
      );
    },
    startTraining: () => {
      const save = currentSave ?? defaultSave();
      enterScene(
        () =>
          new TrainingGame({
            renderer: viewport.renderer,
            input,
            hud: matchHud,
            save,
            onExit: () => backToLobby(''),
          }),
      );
    },
    openCrate: () => {
      if (currentSave) crates.open(currentSave);
    },
    openTrade: (friend: Friend) => {
      if (currentSave) trades.open(friend, session.view().friends);
    },
  });
  lobbyButton.addEventListener('click', () => showLobby(true));

  const loop = new GameLoop(viewport.renderer, {
    update: (step) => {
      if (active) active.update(step);
      else viewer.update(step);
    },
    render: (alpha) => {
      if (active) active.render(alpha);
      else viewer.render();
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
