import * as THREE from 'three';
import { CELL, WALL_H } from '@ld/shared';
import type { Preset } from '../render/presets';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';
import type { ItemArt } from './ItemArt';

function stoneMat(preset: Preset, mask: LightMask, color: number, emissive = 0): THREE.Material {
  const m =
    preset.material === 'lambert'
      ? new THREE.MeshLambertMaterial({ color, emissive })
      : new THREE.MeshPhongMaterial({ color, emissive, shininess: 6 });
  patchMazeMaterial(m, mask);
  return m;
}

/** The Rune Altar (§4.3): a pedestal with three sockets in the middle of the floor. */
export class Altar {
  readonly group = new THREE.Group();
  readonly x: number;
  readonly z: number;
  placed = 0;
  private runes: THREE.Object3D[] = [];
  private glows: THREE.Sprite[] = [];
  private core: THREE.Sprite;
  private disposables: { dispose(): void }[] = [];

  constructor(cx: number, cy: number, preset: Preset, mask: LightMask, art: ItemArt) {
    this.x = (cx + 0.5) * CELL;
    this.z = (cy + 0.5) * CELL;
    this.group.position.set(this.x, 0, this.z);
    const stone = stoneMat(preset, mask, 0x8a8c8f);
    const dark = stoneMat(preset, mask, 0x44464a);
    const geos = [
      new THREE.CylinderGeometry(0.95, 1.05, 0.25, 8).translate(0, 0.125, 0),
      new THREE.CylinderGeometry(0.42, 0.55, 0.75, 8).translate(0, 0.62, 0),
      new THREE.CylinderGeometry(0.78, 0.62, 0.16, 8).translate(0, 1.07, 0),
    ];
    this.group.add(new THREE.Mesh(geos[0], dark), new THREE.Mesh(geos[1], stone), new THREE.Mesh(geos[2], stone));
    this.disposables.push(stone, dark, ...geos);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const rune = art.mesh('rune');
      rune.position.set(Math.cos(a) * 0.45, 1.2, Math.sin(a) * 0.45);
      rune.scale.setScalar(0.8);
      rune.visible = false;
      const glow = art.glow(0x4f7dff, 1.1);
      glow.position.copy(rune.position).add(new THREE.Vector3(0, 0.2, 0));
      glow.visible = false;
      this.runes.push(rune);
      this.glows.push(glow);
      this.group.add(rune, glow);
    }
    this.core = art.glow(0x6f9dff, 2.6);
    this.core.position.y = 1.7;
    this.core.material.opacity = 0.35;
    this.group.add(this.core);
  }

  place(n: number): void {
    this.placed = Math.min(3, this.placed + n);
    this.runes.forEach((r, i) => (r.visible = i < this.placed));
    this.glows.forEach((g, i) => (g.visible = i < this.placed));
  }

  update(time: number): void {
    this.runes.forEach((r, i) => {
      r.position.y = 1.2 + Math.sin(time * 1.5 + i * 2) * 0.06;
      r.rotation.y = time * 0.8 + i;
    });
    const done = this.placed >= 3;
    this.core.material.opacity = (done ? 0.7 : 0.18 + this.placed * 0.1) + Math.sin(time * 2) * 0.08;
    this.core.scale.setScalar(done ? 3.4 : 2.4);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}

/** The Exit Stairway (§4.3): a pit with steps going down and a beam visible through the fog. */
export class ExitStair {
  readonly group = new THREE.Group();
  readonly cell: number;
  readonly x: number;
  readonly z: number;
  private beamMat: THREE.MeshBasicMaterial;
  private disposables: { dispose(): void }[] = [];

  constructor(cell: number, w: number, preset: Preset, mask: LightMask) {
    this.cell = cell;
    this.x = ((cell % w) + 0.5) * CELL;
    this.z = (Math.floor(cell / w) + 0.5) * CELL;
    this.group.position.set(this.x, 0, this.z);
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 24).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    const rimMat = stoneMat(preset, mask, 0x6a6c70);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 24).rotateX(-Math.PI / 2).translate(0, 0.04, 0), rimMat);
    // a few steps spiralling down into the dark
    const stepMat = stoneMat(preset, mask, 0x585a5e);
    const stepGeo = new THREE.BoxGeometry(0.9, 0.06, 0.35);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(stepGeo, stepMat);
      const a = i * 0.8;
      s.position.set(Math.cos(a) * 0.65, -0.05 - i * 0.18, Math.sin(a) * 0.65);
      s.rotation.y = -a;
      this.group.add(s);
    }
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0x7dffb0,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false, // a guide you can see through walls and fog
      fog: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, WALL_H * 3, 16, 1, true).translate(0, WALL_H * 1.5, 0), this.beamMat);
    beam.renderOrder = 6;
    this.group.add(hole, rim, beam);
    this.disposables.push(hole.geometry, hole.material, rim.geometry, rimMat, stepGeo, stepMat, beam.geometry, this.beamMat);
  }

  update(time: number, camX: number, camZ: number): void {
    const d = Math.hypot(camX - this.x, camZ - this.z);
    // fade the beam when you are right next to it
    this.beamMat.opacity = (0.12 + Math.sin(time * 2.5) * 0.04) * Math.min(1, Math.max(0.15, (d - 2) / 8));
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}
