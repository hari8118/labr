import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, TRAPS, WALL_H, WALL_T, type DamageType, type Maze, type TrapDef, type TrapKind, type TrapSpawn } from '@ld/shared';
import type { Preset } from '../render/presets';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';
import type { ItemArt } from '../world/ItemArt';
import type { Particles } from '../render/Particles';

/** Something that can set off a trap and get hurt by it: the player or a monster. */
export interface TrapActor {
  x: number;
  z: number;
  /** Identity, so one blast hits each actor once. */
  key: object;
}

export interface TrapEvents {
  /** An actor is hit. Fire vents call this every frame with damage × dt. */
  hit(trap: Trap, actor: TrapActor, damage: number, type: DamageType): void;
  sound(kind: 'click' | 'spikes' | 'darts' | 'rumble' | 'rocks' | 'hiss' | 'fire', trap: Trap): void;
}

type Phase = 'armed' | 'primed' | 'active' | 'cooldown' | 'spent';

export interface Trap {
  spec: TrapSpawn;
  kind: TrapKind;
  def: TrapDef;
  x: number;
  z: number;
  phase: Phase;
  t: number;
  hits: Set<object>;
  group: THREE.Group;
  moving: THREE.Object3D | null;
  glow: THREE.Sprite | null;
  darts: THREE.Mesh[];
  rocks: THREE.Mesh[];
  /** Spotted by the player (shown on the minimap). */
  seen: boolean;
}

const PLATE = 2.0;
const DAMAGE_TYPE: Record<TrapKind, DamageType> = { spikes: 'slash', darts: 'slash', rocks: 'blunt', fire: 'fire' };

/**
 * Dungeon traps (see shared/traps.ts for the rules). Built once per layout, rebuilt after each Shift.
 * Pressure plates are a little darker than the floor: in good light a careful player can step around
 * them. Falling rocks give themselves away with trickling dust.
 */
export class Traps {
  readonly group = new THREE.Group();
  list: Trap[] = [];
  private mats: THREE.Material[] = [];
  private geos: Record<string, THREE.BufferGeometry> = {};
  private plateMat!: THREE.Material;
  private metalMat!: THREE.Material;
  private darkMat!: THREE.Material;
  private rockMat!: THREE.Material;
  private dartMat = new THREE.MeshBasicMaterial({ color: 0x3a3028 });
  private flameMat = new THREE.MeshBasicMaterial({
    color: 0xff7a2a,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  private dustTimer = 0;

  constructor(
    private art: ItemArt,
    private particles: Particles,
    private mask: LightMask,
  ) {
    this.geos.plate = new THREE.BoxGeometry(PLATE, 0.05, PLATE).translate(0, 0.02, 0);
    const cones: THREE.BufferGeometry[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        cones.push(new THREE.ConeGeometry(0.08, 0.75, 5).translate(i * 0.6, 0.375, j * 0.6));
        cones.push(new THREE.ConeGeometry(0.06, 0.55, 5).translate(i * 0.6 + 0.3, 0.275, j * 0.6 + 0.3));
      }
    this.geos.spikes = mergeGeometries(cones)!;
    const bars: THREE.BufferGeometry[] = [new THREE.BoxGeometry(1.5, 0.04, 1.5).translate(0, 0.02, 0)];
    this.geos.grate = mergeGeometries(bars)!;
    const grill: THREE.BufferGeometry[] = [];
    for (let i = -2; i <= 2; i++) grill.push(new THREE.BoxGeometry(0.06, 0.05, 1.4).translate(i * 0.28, 0.045, 0));
    this.geos.grill = mergeGeometries(grill)!;
    this.geos.flame = new THREE.ConeGeometry(0.55, 2.4, 8, 1, true).translate(0, 1.2, 0);
    this.geos.slit = new THREE.BoxGeometry(0.04, 0.1, 1.0);
    this.geos.dart = new THREE.CylinderGeometry(0.012, 0.012, 0.32, 4).rotateZ(Math.PI / 2);
    this.geos.crack = new THREE.CircleGeometry(1.1, 7).rotateX(Math.PI / 2);
    this.geos.rock = new THREE.DodecahedronGeometry(0.28, 0);
  }

  setPreset(preset: Preset): void {
    this.mats.forEach((m) => m.dispose());
    const make = (color: number) => {
      const m =
        preset.material === 'lambert' ? new THREE.MeshLambertMaterial({ color }) : new THREE.MeshPhongMaterial({ color, shininess: 8 });
      patchMazeMaterial(m, this.mask);
      this.mats.push(m);
      return m;
    };
    this.plateMat = make(0x404246);
    this.metalMat = make(0x8a8d92);
    this.darkMat = make(0x161617);
    this.rockMat = make(0x6a6c70);
  }

  clear(): void {
    for (const t of this.list) {
      t.group.removeFromParent();
      t.glow?.material.dispose();
    }
    this.list = [];
  }

  build(spawns: TrapSpawn[], maze: Maze): void {
    this.clear();
    for (const s of spawns) {
      const x = ((s.cell % maze.w) + 0.5) * CELL;
      const z = (Math.floor(s.cell / maze.w) + 0.5) * CELL;
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const t: Trap = {
        spec: s,
        kind: s.kind,
        def: TRAPS[s.kind],
        x,
        z,
        phase: s.kind === 'fire' ? 'cooldown' : 'armed',
        t: s.kind === 'fire' ? Math.random() * TRAPS.fire.rearm : 0,
        hits: new Set(),
        group,
        moving: null,
        glow: null,
        darts: [],
        rocks: [],
        seen: false,
      };
      if (s.kind === 'spikes' || s.kind === 'darts') group.add(new THREE.Mesh(this.geos.plate, this.plateMat));
      if (s.kind === 'spikes') {
        const sp = new THREE.Mesh(this.geos.spikes, this.metalMat);
        sp.position.y = -0.8;
        group.add(sp);
        t.moving = sp;
      } else if (s.kind === 'darts') {
        // slits in both side walls; the darts cross the corridor
        const face = CELL / 2 - WALL_T / 2 - 0.01;
        for (const side of [-1, 1]) {
          const slit = new THREE.Mesh(this.geos.slit, this.darkMat);
          if (s.axis === 0) slit.position.set(side * face, 1.15, 0);
          else {
            slit.rotation.y = Math.PI / 2;
            slit.position.set(0, 1.15, side * face);
          }
          group.add(slit);
        }
        for (let i = 0; i < 4; i++) {
          const d = new THREE.Mesh(this.geos.dart, this.dartMat);
          if (s.axis === 1) d.rotation.y = Math.PI / 2;
          d.visible = false;
          group.add(d);
          t.darts.push(d);
        }
      } else if (s.kind === 'fire') {
        group.add(new THREE.Mesh(this.geos.grate, this.darkMat), new THREE.Mesh(this.geos.grill, this.metalMat));
        const flame = new THREE.Mesh(this.geos.flame, this.flameMat);
        flame.scale.set(1, 0.01, 1);
        flame.visible = false;
        group.add(flame);
        t.moving = flame;
        const glow = this.art.glow(0xff7a2a, 3.2);
        glow.position.y = 0.9;
        glow.visible = false;
        group.add(glow);
        t.glow = glow;
      } else if (s.kind === 'rocks') {
        const crack = new THREE.Mesh(this.geos.crack, this.darkMat);
        crack.position.y = WALL_H - 0.01;
        group.add(crack);
        for (let i = 0; i < 6; i++) {
          const r = new THREE.Mesh(this.geos.rock, this.rockMat);
          const a = (i / 6) * Math.PI * 2;
          r.position.set(Math.cos(a) * 0.7 * Math.random(), WALL_H - 0.3, Math.sin(a) * 0.7 * Math.random());
          r.scale.setScalar(0.7 + Math.random() * 0.7);
          r.rotation.set(Math.random() * 3, Math.random() * 3, 0);
          r.visible = false;
          group.add(r);
          t.rocks.push(r);
        }
      }
      this.group.add(group);
      this.list.push(t);
    }
  }

  /** The trap whose zone (x, z) is in, for the player's own trigger checks. */
  private onPlate(t: Trap, x: number, z: number): boolean {
    return Math.abs(x - t.x) < PLATE / 2 && Math.abs(z - t.z) < PLATE / 2;
  }

  /** In the line of the darts: anywhere across the corridor, within the plate's length along it. */
  private inDartLine(t: Trap, x: number, z: number): boolean {
    const along = t.spec.axis === 0 ? Math.abs(z - t.z) : Math.abs(x - t.x);
    const across = t.spec.axis === 0 ? Math.abs(x - t.x) : Math.abs(z - t.z);
    return along < 0.9 && across < CELL / 2;
  }

  private set(t: Trap, phase: Phase): void {
    t.phase = phase;
    t.t = 0;
    if (phase === 'active') t.hits.clear();
  }

  update(dt: number, actors: TrapActor[], events: TrapEvents, camX: number, camZ: number, viewDistance: number): void {
    this.dustTimer -= dt;
    const dust = this.dustTimer <= 0;
    if (dust) this.dustTimer = 0.25;
    for (const t of this.list) {
      const near = Math.hypot(t.x - camX, t.z - camZ);
      t.group.visible = near < viewDistance + 2;
      if (near < 3.5) t.seen = true;
      t.t += dt;
      switch (t.kind) {
        case 'spikes':
        case 'darts':
          this.updatePlate(t, dt, actors, events);
          break;
        case 'fire':
          this.updateFire(t, dt, actors, events, near < 40);
          break;
        case 'rocks':
          this.updateRocks(t, actors, events, dust && near < 7);
          break;
      }
    }
  }

  private updatePlate(t: Trap, dt: number, actors: TrapActor[], ev: TrapEvents): void {
    const def = t.def;
    if (t.phase === 'armed') {
      if (actors.some((a) => this.onPlate(t, a.x, a.z))) {
        this.set(t, 'primed');
        ev.sound('click', t);
        if (t.moving) t.moving.position.y = -0.55; // the plate sinks a little: a warning
      }
      return;
    }
    if (t.phase === 'primed') {
      if (t.t >= def.delay) {
        this.set(t, 'active');
        ev.sound(t.kind === 'spikes' ? 'spikes' : 'darts', t);
        if (t.kind === 'darts') {
          // darts fly out of one wall toward the other
          const from = Math.random() < 0.5 ? -1 : 1;
          t.darts.forEach((d, i) => {
            d.visible = true;
            d.userData.from = from;
            d.userData.off = (i - 1.5) * 0.4;
            d.userData.h = 0.7 + (i % 2) * 0.6;
          });
        }
      }
      return;
    }
    if (t.phase === 'active') {
      const zone = (a: TrapActor) => (t.kind === 'spikes' ? this.onPlate(t, a.x, a.z) : this.inDartLine(t, a.x, a.z));
      if (t.kind === 'spikes' && t.moving) t.moving.position.y = Math.min(0, -0.55 + t.t * 12);
      if (t.kind === 'darts') {
        const k = Math.min(1, t.t / def.active);
        const half = CELL / 2 - WALL_T / 2;
        for (const d of t.darts) {
          const pos = d.userData.from * half * (1 - 2 * k);
          if (t.spec.axis === 0) d.position.set(pos, d.userData.h, d.userData.off);
          else d.position.set(d.userData.off, d.userData.h, pos);
        }
      }
      for (const a of actors) {
        if (t.hits.has(a.key) || !zone(a)) continue;
        t.hits.add(a.key);
        ev.hit(t, a, def.damage, DAMAGE_TYPE[t.kind]);
      }
      if (t.t >= def.active) {
        this.set(t, 'cooldown');
        t.darts.forEach((d) => (d.visible = false));
      }
      return;
    }
    if (t.phase === 'cooldown') {
      if (t.kind === 'spikes' && t.moving) t.moving.position.y = Math.max(-0.8, t.moving.position.y - dt * 1.5);
      if (t.t >= def.rearm) this.set(t, 'armed');
    }
  }

  private updateFire(t: Trap, dt: number, actors: TrapActor[], ev: TrapEvents, animate: boolean): void {
    const def = t.def;
    const flame = t.moving!;
    if (t.phase === 'cooldown') {
      flame.visible = false;
      t.glow!.visible = false;
      if (t.t >= def.rearm) {
        this.set(t, 'primed');
        if (animate) ev.sound('hiss', t);
      }
      return;
    }
    if (t.phase === 'primed') {
      // sparks before the burst: the warning
      if (animate && Math.random() < dt * 30) this.particles.emit(t.x, 0.1, t.z, 1, 0xffb050, { speed: 1.2, up: 3, life: 0.4, gravity: 2, spread: 1 });
      if (t.t >= def.delay) {
        this.set(t, 'active');
        if (animate) ev.sound('fire', t);
      }
      return;
    }
    if (t.phase === 'active') {
      const k = Math.min(1, t.t / 0.2) * Math.min(1, (def.active - t.t) / 0.25);
      flame.visible = true;
      flame.scale.set(1 + Math.sin(t.t * 31) * 0.08, Math.max(0.01, k * (0.9 + Math.sin(t.t * 23) * 0.1)), 1 + Math.cos(t.t * 27) * 0.08);
      t.glow!.visible = true;
      t.glow!.scale.setScalar(3.2 * k);
      if (animate && Math.random() < dt * 40) this.particles.emit(t.x, 0.3, t.z, 2, 0xff8a2a, { speed: 0.8, up: 4, life: 0.5, gravity: -2, spread: 0.8 });
      for (const a of actors) if (Math.hypot(a.x - t.x, a.z - t.z) < 1.0) ev.hit(t, a, def.damage * dt, 'fire');
      if (t.t >= def.active) this.set(t, 'cooldown');
    }
  }

  private updateRocks(t: Trap, actors: TrapActor[], ev: TrapEvents, dust: boolean): void {
    const def = t.def;
    if (t.phase === 'armed') {
      // dust trickles from the cracked ceiling: the only warning
      if (dust) this.particles.emit(t.x + (Math.random() - 0.5) * 1.6, WALL_H - 0.1, t.z + (Math.random() - 0.5) * 1.6, 1, 0x7a7c80, { speed: 0.1, up: -0.5, life: 2.2, gravity: 2, spread: 0.2 });
      if (actors.some((a) => Math.hypot(a.x - t.x, a.z - t.z) < 1.4)) {
        this.set(t, 'primed');
        ev.sound('rumble', t);
        this.particles.emit(t.x, WALL_H - 0.2, t.z, 16, 0x7a7c80, { speed: 0.8, up: -1, life: 1.2, gravity: 4, spread: 1.6 });
      }
      return;
    }
    if (t.phase === 'primed') {
      if (t.t >= def.delay) {
        this.set(t, 'active');
        t.rocks.forEach((r) => (r.visible = true));
      }
      return;
    }
    if (t.phase === 'active') {
      const k = Math.min(1, t.t / def.active);
      for (const r of t.rocks) r.position.y = WALL_H - 0.3 - (WALL_H - 0.45) * k * k;
      if (k >= 1) {
        ev.sound('rocks', t);
        this.particles.emit(t.x, 0.3, t.z, 24, 0x86888b, { speed: 2.5, life: 1.0, gravity: 6, spread: 1.4 });
        for (const a of actors) {
          if (Math.hypot(a.x - t.x, a.z - t.z) < 1.8) ev.hit(t, a, def.damage, 'blunt');
        }
        this.set(t, 'spent');
      }
    }
  }

  /** Shader warm-up: one of each piece, visible. */
  warmUpObjects(): THREE.Object3D[] {
    const g = new THREE.Group();
    for (const [k, geo] of Object.entries(this.geos)) {
      const mat = k === 'flame' ? this.flameMat : k === 'dart' ? this.dartMat : k === 'spikes' || k === 'grill' ? this.metalMat : k === 'rock' ? this.rockMat : this.plateMat;
      g.add(new THREE.Mesh(geo, mat));
    }
    return [g];
  }
}
