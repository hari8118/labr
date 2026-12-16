import * as THREE from 'three';
import type { Body, PlayOptions } from './Avatar';

/**
 * Monsters built from simple shapes and animated in code: the Cave Spider and the Evil Rabbit
 * (no free rigged models exist for them). They answer the same calls as a KayKit Avatar:
 * walk/run clips drive the gait, attack clips a lunge, hit a flinch, death a collapse.
 * Meshes carry userData.matName 'flat:RRGGBB', so Models gives them lit, preset-aware materials.
 */
type Mode = 'idle' | 'move' | 'attack' | 'hit' | 'die' | 'rise';

const ATTACKS = new Set(['chop', 'slice', 'heavyChop', 'punch', 'cast', 'shoot', 'spin', 'leap']);
const MOVES = new Set(['walk', 'run', 'runSkel', 'shamble', 'walkB', 'runB', 'sneak', 'walkBack']);

function flat(color: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color });
  return m;
}

function part(geo: THREE.BufferGeometry, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, flat(color));
  mesh.userData.matName = `flat:${color.toString(16).padStart(6, '0')}`;
  mesh.frustumCulled = false;
  return mesh;
}

function glowEye(r: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), fog: false }));
  mesh.userData.ownMaterial = true;
  mesh.frustumCulled = false;
  return mesh;
}

abstract class ProcBody implements Body {
  readonly root = new THREE.Group();
  readonly model = new THREE.Group();
  /** Animated in code; `model` is left for the monster's size and elite scale. */
  protected inner = new THREE.Group();
  current = '';
  protected mode: Mode = 'idle';
  protected t = 0;
  protected modeT = 0;
  protected rate = 1;
  protected once = false;

  constructor() {
    this.root.add(this.model);
    this.model.add(this.inner);
  }

  duration(name: string): number {
    if (ATTACKS.has(name)) return 0.6;
    if (name === 'hit' || name === 'hitB') return 0.35;
    if (name === 'collapse' || name === 'death') return 1;
    if (name === 'rise' || name === 'awaken') return 1.2;
    return 1;
  }

  play(name: string, opts: PlayOptions = {}): void {
    if (name === this.current && !opts.restart) {
      this.rate = opts.timeScale ?? 1;
      return;
    }
    this.current = name;
    this.rate = opts.timeScale ?? 1;
    this.once = !!opts.once;
    this.modeT = 0;
    this.mode = ATTACKS.has(name)
      ? 'attack'
      : name === 'hit' || name === 'hitB'
        ? 'hit'
        : name === 'collapse' || name === 'death'
          ? 'die'
          : name === 'rise' || name === 'awaken'
            ? 'rise'
            : MOVES.has(name)
              ? 'move'
              : 'idle';
  }

  update(dt: number): void {
    this.t += dt * (this.mode === 'move' ? this.rate : 1);
    this.modeT += dt * (this.mode === 'attack' ? this.rate : 1);
    this.pose();
  }

  protected abstract pose(): void;

  dispose(): void {
    this.model.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      if (mesh.userData.ownMaterial) (mesh.material as THREE.Material).dispose();
    });
    this.root.removeFromParent();
  }
}

/** Cave Spider: a black-brown body, eight jointed legs, a cluster of red eyes and fangs. ~1.5 m across. */
export class SpiderBody extends ProcBody {
  private body = new THREE.Group();
  private legs: { hip: THREE.Group; knee: THREE.Group; side: number; phase: number; base: number }[] = [];
  private fangs: THREE.Mesh[] = [];

  constructor(eyes: number) {
    super();
    const dark = 0x54443a;
    const hair = 0x6e5646;
    const abdomen = part(new THREE.SphereGeometry(0.36, 12, 10), dark);
    abdomen.scale.set(1, 0.8, 1.25);
    abdomen.position.set(0, 0.46, -0.42);
    const mark = part(new THREE.SphereGeometry(0.16, 8, 6), 0x7a1a12);
    mark.scale.set(1, 0.35, 1.3);
    mark.position.set(0, 0.72, -0.45);
    const thorax = part(new THREE.SphereGeometry(0.25, 12, 10), hair);
    thorax.scale.set(1, 0.75, 1.1);
    thorax.position.set(0, 0.42, 0.05);
    const head = part(new THREE.SphereGeometry(0.17, 10, 8), dark);
    head.position.set(0, 0.42, 0.3);
    this.body.add(abdomen, mark, thorax, head);
    // eight eyes: two big, six small
    const eyePos: [number, number, number, number][] = [
      [-0.06, 0.5, 0.45, 0.04],
      [0.06, 0.5, 0.45, 0.04],
      [-0.12, 0.53, 0.4, 0.025],
      [0.12, 0.53, 0.4, 0.025],
      [-0.03, 0.57, 0.42, 0.022],
      [0.03, 0.57, 0.42, 0.022],
      [-0.14, 0.47, 0.38, 0.02],
      [0.14, 0.47, 0.38, 0.02],
    ];
    for (const [x, y, z, r] of eyePos) {
      const e = glowEye(r, eyes);
      e.position.set(x, y, z);
      this.body.add(e);
    }
    for (const s of [-1, 1]) {
      const f = part(new THREE.ConeGeometry(0.035, 0.16, 5), 0xd8cfc0);
      f.rotation.x = Math.PI;
      f.position.set(s * 0.06, 0.3, 0.44);
      this.fangs.push(f);
      this.body.add(f);
    }
    this.inner.add(this.body);
    // legs: upper segment up and out, lower segment down to the floor
    const upperGeo = new THREE.CylinderGeometry(0.035, 0.03, 0.55, 5).translate(0, 0.275, 0);
    const lowerGeo = new THREE.CylinderGeometry(0.028, 0.012, 0.7, 5).translate(0, -0.35, 0);
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) {
        const hip = new THREE.Group();
        hip.position.set(side * 0.16, 0.44, 0.18 - i * 0.12);
        const base = (0.55 - i * 0.38) * side;
        hip.rotation.order = 'YZX';
        const upper = part(upperGeo, hair);
        hip.add(upper);
        const knee = new THREE.Group();
        knee.position.y = 0.55;
        knee.add(part(lowerGeo, dark));
        hip.add(knee);
        this.inner.add(hip);
        this.legs.push({ hip, knee, side, phase: (i % 2 === 0 ? 0 : Math.PI) + (side > 0 ? Math.PI : 0), base });
      }
    }
  }

  protected pose(): void {
    const t = this.t;
    const moving = this.mode === 'move';
    const gait = moving ? 11 : 0;
    let lunge = 0;
    let rear = 0;
    if (this.mode === 'attack') {
      const k = Math.min(1, this.modeT / 0.5);
      rear = Math.sin(k * Math.PI);
      lunge = k > 0.4 ? Math.sin(((k - 0.4) / 0.6) * Math.PI) : 0;
    }
    const hit = this.mode === 'hit' ? Math.max(0, 1 - this.modeT / 0.35) : 0;
    const die = this.mode === 'die' ? Math.min(1, this.modeT / 0.6) : 0;
    const rise = this.mode === 'rise' ? Math.min(1, this.modeT / 1.1) : 1;
    this.body.position.set(0, (moving ? Math.abs(Math.sin(t * gait)) * 0.04 : Math.sin(t * 2) * 0.01) - die * 0.3, lunge * 0.35 - hit * 0.15);
    this.body.rotation.x = -rear * 0.5 + hit * 0.2;
    this.inner.rotation.z = die * Math.PI * 0.95;
    this.inner.position.y = die * 0.6;
    this.inner.scale.y = 0.3 + 0.7 * rise;
    for (const f of this.fangs) f.rotation.z = Math.sin(t * 20) * 0.15 * (rear + (moving ? 0.3 : 0.1));
    for (const L of this.legs) {
      const swing = moving ? Math.sin(t * gait + L.phase) * 0.35 : Math.sin(t * 1.5 + L.phase) * 0.03;
      const lift = moving ? Math.max(0, Math.cos(t * gait + L.phase)) * 0.35 : 0;
      L.hip.rotation.y = L.base + swing;
      // splay out, then the knee folds down to the floor; curled up when dead
      L.hip.rotation.z = -L.side * (1.0 + lift * 0.4 - die * 0.9) - (L.base > 0 === L.side > 0 ? 0 : 0);
      L.knee.rotation.z = L.side * (2.1 - die * 1.2 + lift * 0.3);
    }
  }
}

/** Evil Rabbit: dirty white fur, long ears, glowing red eyes and fangs. ~0.6 m tall, hops. */
export class RabbitBody extends ProcBody {
  private body = new THREE.Group();
  private head = new THREE.Group();
  private ears: THREE.Mesh[] = [];
  private feet: THREE.Mesh[] = [];

  constructor(eyes: number) {
    super();
    const fur = 0xcfc6b8;
    const darkFur = 0x9a8f80;
    const torso = part(new THREE.SphereGeometry(0.22, 12, 10), fur);
    torso.scale.set(1, 1.05, 1.35);
    torso.position.set(0, 0.3, -0.05);
    const tail = part(new THREE.SphereGeometry(0.07, 8, 6), 0xe8e2d8);
    tail.position.set(0, 0.36, -0.33);
    const blood = part(new THREE.SphereGeometry(0.09, 8, 6), 0x6a1410);
    blood.scale.set(1.4, 0.5, 1);
    blood.position.set(0, 0.24, 0.2);
    this.body.add(torso, tail, blood);
    const skull = part(new THREE.SphereGeometry(0.14, 12, 10), fur);
    skull.scale.set(1, 0.95, 1.15);
    this.head.add(skull);
    for (const s of [-1, 1]) {
      const ear = part(new THREE.CapsuleGeometry(0.04, 0.26, 4, 8).translate(0, 0.17, 0), darkFur);
      ear.scale.set(1, 1, 0.45);
      ear.position.set(s * 0.06, 0.1, -0.03);
      ear.rotation.z = -s * 0.25;
      this.ears.push(ear);
      this.head.add(ear);
      const eye = glowEye(0.032, eyes);
      eye.position.set(s * 0.075, 0.03, 0.12);
      this.head.add(eye);
      const fang = part(new THREE.ConeGeometry(0.018, 0.07, 4), 0xf0ece0);
      fang.rotation.x = Math.PI;
      fang.position.set(s * 0.025, -0.08, 0.13);
      this.head.add(fang);
      const foot = part(new THREE.CapsuleGeometry(0.05, 0.14, 4, 6).rotateX(Math.PI / 2), darkFur);
      foot.position.set(s * 0.12, 0.05, -0.08);
      this.feet.push(foot);
      this.inner.add(foot);
    }
    const nose = part(new THREE.SphereGeometry(0.025, 6, 4), 0x7a2a2a);
    nose.position.set(0, -0.01, 0.16);
    this.head.add(nose);
    this.head.position.set(0, 0.5, 0.2);
    this.body.add(this.head);
    this.inner.add(this.body);
  }

  protected pose(): void {
    const t = this.t;
    const moving = this.mode === 'move';
    // hops: a quick arc, then a short pause on the ground
    const hopT = (t * 2.4) % 1;
    const hop = moving ? Math.max(0, Math.sin(Math.min(1, hopT / 0.7) * Math.PI)) : 0;
    let bite = 0;
    if (this.mode === 'attack') {
      const k = Math.min(1, this.modeT / 0.45);
      bite = Math.sin(k * Math.PI);
    }
    const hit = this.mode === 'hit' ? Math.max(0, 1 - this.modeT / 0.35) : 0;
    const die = this.mode === 'die' ? Math.min(1, this.modeT / 0.5) : 0;
    const rise = this.mode === 'rise' ? Math.min(1, this.modeT / 1.1) : 1;
    this.body.position.set(0, hop * 0.35 + bite * 0.25, bite * 0.35 - hit * 0.1);
    this.body.scale.set(1, 1 - hop * 0.1 + (moving && hopT > 0.7 ? -0.08 : 0), 1 + hop * 0.12);
    this.body.rotation.x = -hop * 0.25 + bite * 0.3;
    this.head.rotation.x = bite * 0.5 + Math.sin(t * 7) * 0.04;
    this.head.rotation.y = !moving ? Math.sin(t * 1.3) * 0.25 : 0;
    for (const [i, e] of this.ears.entries()) e.rotation.x = -hop * 0.6 - bite * 0.5 + Math.sin(t * 3 + i) * 0.05;
    for (const f of this.feet) f.position.z = -0.08 - hop * 0.12;
    this.inner.rotation.z = die * Math.PI * 0.5;
    this.inner.position.y = die * 0.1;
    this.inner.scale.setScalar(0.2 + 0.8 * rise);
  }
}

/** Standing height of the procedural bodies, for the ceiling limit on random sizes. */
export const PROC_HEIGHT = { spider: 0.75, rabbit: 0.7 } as const;
