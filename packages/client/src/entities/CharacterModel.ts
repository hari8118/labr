import * as THREE from 'three';
import type { HandTorch } from '../world/torch';

/**
 * Low-poly procedural Seeker (§8.5, §16) used in third-person and, later, for teammates.
 * Placeholder until the CC0 character pack is integrated; same rig points.
 */
export class CharacterModel {
  readonly root = new THREE.Group();
  private legL: THREE.Object3D;
  private legR: THREE.Object3D;
  private armL: THREE.Object3D;
  private armR: THREE.Object3D;
  private body: THREE.Object3D;
  private phase = 0;
  private disposables: { dispose(): void }[] = [];

  constructor(outfit: number, torch: HandTorch) {
    const lam = (c: number) => {
      const m = new THREE.MeshLambertMaterial({ color: c });
      this.disposables.push(m);
      return m;
    };
    const box = (w: number, h: number, d: number, ty: number) => {
      const g = new THREE.BoxGeometry(w, h, d).translate(0, ty, 0);
      this.disposables.push(g);
      return g;
    };
    const cloth = lam(outfit);
    const dark = lam(0x231d19);
    const skin = lam(0x8a6650);

    this.body = new THREE.Group();
    this.root.add(this.body);
    const torso = new THREE.Mesh(box(0.44, 0.58, 0.26, 0), cloth);
    torso.position.y = 1.15;
    const belt = new THREE.Mesh(box(0.46, 0.08, 0.28, 0), dark);
    belt.position.y = 0.9;
    const headGeo = new THREE.IcosahedronGeometry(0.15, 1);
    this.disposables.push(headGeo);
    const head = new THREE.Mesh(headGeo, skin);
    head.position.y = 1.6;
    const hoodGeo = new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.7);
    this.disposables.push(hoodGeo);
    const hood = new THREE.Mesh(hoodGeo, cloth);
    hood.position.set(0, 1.61, 0.02);
    hood.rotation.x = 0.55;
    this.body.add(torso, belt, head, hood);

    const limb = (w: number, h: number, x: number, y: number, mat: THREE.Material) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      pivot.add(new THREE.Mesh(box(w, h, w, -h / 2), mat));
      this.body.add(pivot);
      return pivot;
    };
    this.legL = limb(0.15, 0.86, -0.11, 0.86, dark);
    this.legR = limb(0.15, 0.86, 0.11, 0.86, dark);
    this.armL = limb(0.11, 0.6, -0.29, 1.42, cloth);
    this.armR = limb(0.11, 0.6, 0.29, 1.42, cloth);

    // torch in the right hand, raised forward
    torch.group.position.set(0, -0.58, -0.02);
    torch.group.rotation.x = 0.9;
    this.armR.add(torch.group);
    this.armR.rotation.x = -0.95;

    this.root.traverse((o) => {
      o.frustumCulled = true;
    });
  }

  /** speed in m/s, yaw in radians. */
  update(dt: number, speed: number, x: number, z: number, yaw: number): void {
    this.root.position.set(x, 0, z);
    this.root.rotation.y = yaw;
    const moving = Math.min(1, speed / 3.5);
    this.phase += dt * (4 + speed * 1.6) * (moving > 0.05 ? 1 : 0);
    const swing = Math.sin(this.phase) * 0.6 * moving;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.armR.rotation.x = -0.95 + Math.sin(this.phase * 2) * 0.04 * moving;
    this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.05 * moving;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
