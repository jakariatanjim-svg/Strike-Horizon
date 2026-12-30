import * as THREE from 'three';
import { box, cylinder, extrudeOutline, lathe } from '../core/geometry';
import type { GunDef, MagazineStyle } from '../data/guns';

/**
 * Builds a gun from code. The model points along +X, with the muzzle at the
 * positive end, so the viewer and the player's hand rotate it the same way.
 * Body parts are tagged with userData.skinRole = 'body' so a skin can recolour them.
 */
export function buildGunModel(gun: GunDef): THREE.Group {
  const group = new THREE.Group();
  group.name = gun.id;

  const body = new THREE.MeshStandardMaterial({ color: gun.model.color, roughness: 0.55, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: darken(gun.model.color, 0.55), roughness: 0.7, metalness: 0.2 });

  const add: Adder = (geometry, material, x, y, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (material === body) mesh.userData.skinRole = 'body';
    group.add(mesh);
    return mesh;
  };

  if (gun.category === 'melee') {
    buildMelee(gun, body, dark, add);
  } else {
    buildFirearm(gun, body, dark, add);
  }
  return group;
}

type Adder = (
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z?: number,
) => THREE.Mesh;

function buildFirearm(gun: GunDef, body: THREE.Material, dark: THREE.Material, add: Adder): void {
  const length = gun.model.length;
  const receiverLength = length * 0.45;
  const barrelLength = length * 0.42;
  const barrelX = receiverLength / 2 + barrelLength / 2;

  add(box(receiverLength, 0.11, 0.09), body, 0, 0);
  add(cylinder(0.018, 0.018, barrelLength, 12), dark, barrelX, 0.01).rotation.z = Math.PI / 2;
  add(box(length * 0.22, 0.08, 0.07), dark, -(receiverLength / 2 + length * 0.11), 0.01);
  add(box(0.04, 0.14, 0.06), dark, -length * 0.02, -0.12).rotation.z = -0.2;
  add(box(length * 0.12, 0.025, 0.02), dark, 0, 0.07);

  switch (gun.category) {
    case 'sniper':
    case 'marksman':
      add(cylinder(0.03, 0.03, 0.2, 14), dark, 0, 0.12).rotation.z = Math.PI / 2;
      break;
    case 'shotgun':
      add(box(length * 0.18, 0.05, 0.05), dark, barrelX - length * 0.1, -0.05);
      break;
    case 'lmg':
      [1, -1].forEach((side) => {
        add(cylinder(0.008, 0.008, 0.2, 6), dark, barrelX - length * 0.1, -0.12, side * 0.04).rotation.z = 0.15;
      });
      break;
    default:
      break;
  }

  addMagazine(gun.model.magazine, length, body, dark, add);
}

function addMagazine(style: MagazineStyle, length: number, body: THREE.Material, dark: THREE.Material, add: Adder): void {
  switch (style) {
    case 'box':
      add(box(0.05, 0.16, 0.05), dark, 0, -0.13);
      break;
    case 'curved':
      add(box(0.05, 0.18, 0.05), dark, 0.01, -0.13).rotation.z = -0.25;
      break;
    case 'drum':
      add(cylinder(0.07, 0.07, 0.06, 20), dark, 0, -0.1, 0.02).rotation.x = Math.PI / 2;
      break;
    case 'tube':
      add(cylinder(0.022, 0.022, length * 0.45, 10), body, length * 0.1, -0.05).rotation.z = Math.PI / 2;
      break;
    case 'none':
      break;
  }
}

function buildMelee(gun: GunDef, body: THREE.Material, dark: THREE.Material, add: Adder): void {
  const length = gun.model.length;
  const shape = gun.model.shape ?? 'blade';

  if (shape === 'fist') {
    add(box(0.12, 0.1, 0.1), body, 0.02, 0);
    return;
  }

  if (shape === 'bat') {
    // A lathe spins around Y. Turn it so the handle lies along X.
    const bat = add(
      lathe([
        [0.018, 0],
        [0.024, length * 0.2],
        [0.036, length * 0.6],
        [0.045, length * 0.92],
        [0.04, length],
      ]),
      body,
      0,
      0,
    );
    bat.rotation.z = -Math.PI / 2;
    bat.position.x = -length / 2;
    return;
  }

  if (shape === 'pan') {
    add(cylinder(0.15, 0.15, 0.02, 24), body, length * 0.4, 0).rotation.x = Math.PI / 2;
    add(box(length * 0.6, 0.03, 0.03), dark, -length * 0.15, 0);
    return;
  }

  // Blade: a flat outline, extruded, with a short grip behind it.
  add(
    extrudeOutline(
      [
        [0, -0.03],
        [length * 0.8, -0.035],
        [length, 0],
        [length * 0.8, 0.035],
        [0, 0.03],
      ],
      0.01,
    ),
    body,
    length / 2,
    0,
  );
  add(box(0.1, 0.04, 0.035), dark, -0.05, 0);
}

function darken(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 0xff) * factor);
  const g = Math.round(((color >> 8) & 0xff) * factor);
  const b = Math.round((color & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}
