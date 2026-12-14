import * as THREE from 'three';
import type { WeaponKind } from '@ld/shared';
import type { HandTorch } from '../world/torch';
import type { ItemArt } from '../world/ItemArt';

// held low and angled across the right corner, not as an upright pole in the middle of the view
const REST = new THREE.Euler(-0.55, 0.2, -0.95);
const WINDUP = new THREE.Euler(0.45, 0.3, -1.15);
const STRIKE = new THREE.Euler(-1.55, -0.35, 0.95);

/**
 * First-person hands (§8.5): torch in the left hand, weapon in the right.
 * Drawn in its own small scene after the world (with a cleared depth buffer),
 * so it never clips into walls and keeps correct self-overlap.
 */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly root = new THREE.Group();
  private torchHolder = new THREE.Group();
  private weaponHolder = new THREE.Group();
  private weapon: THREE.Object3D | null = null;
  private kind: WeaponKind | null = null;
  private light: THREE.PointLight;
  private swingT = -1;
  private swingDur = 0.5;
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private qa = new THREE.Quaternion();
  private flameLocal = new THREE.Vector3();
  private shield: THREE.Object3D | null = null;

  constructor(
    private art: ItemArt,
    private torch: HandTorch,
  ) {
    this.scene.add(this.root);
    this.root.add(this.torchHolder, this.weaponHolder);
    this.torchHolder.add(torch.group);
    this.torchHolder.position.set(-0.36, -0.74, -0.6);
    this.torchHolder.rotation.set(-0.45, -0.12, 0.16);
    this.weaponHolder.position.set(0.33, -0.56, -0.6);
    this.light = new THREE.PointLight(0xffc896, 5, 4, 1);
    // a faint cool key from above-right so steel reads as steel under the orange torch
    const cool = new THREE.DirectionalLight(0x8ea0d0, 0.9);
    cool.position.set(1.2, 2, 0.4);
    cool.target.position.set(0, 0, -1);
    this.root.add(cool, cool.target); // turns with the camera, so the hands never change shade as you look around
    this.scene.add(new THREE.AmbientLight(0x5c5c64, 1.2), this.light);
  }

  /** A raised Wooden Shield in the left hand instead of the torch (§9.5). */
  setShield(on: boolean): void {
    if (on === !!this.shield) return;
    if (on) {
      this.shield = this.art.mesh('shield', true);
      // upright, facing forward, covering the lower left of the view
      this.shield.rotation.set(Math.PI / 2 - 0.15, 0, 0.25);
      this.shield.position.set(-0.38, -0.42, -0.62);
      this.root.add(this.shield);
    } else if (this.shield) {
      this.art.release(this.shield);
      this.shield.removeFromParent();
      this.shield = null;
    }
  }

  setWeapon(kind: WeaponKind): void {
    if (kind === this.kind) return;
    this.kind = kind;
    if (this.weapon) {
      this.art.release(this.weapon);
      this.weapon.removeFromParent();
    }
    if (kind === 'fists') {
      this.weapon = this.art.mesh('fist', true);
      this.weapon.rotation.set(-0.15, 0.2, 0);
    } else {
      const m = this.art.mesh(kind, true);
      // show the flat of the blade, not its edge
      if (kind === 'sword') m.rotation.y = Math.PI / 2;
      this.weapon = m;
    }
    this.weaponHolder.add(this.weapon);
    this.weaponHolder.setRotationFromEuler(kind === 'fists' ? new THREE.Euler() : REST);
  }

  /** 0..1 while Attack is held: the weapon is drawn back (a heavy attack is ready at 1). */
  charge = 0;

  attack(duration: number): void {
    this.swingT = 0;
    this.swingDur = duration;
    this.charge = 0;
  }

  update(dt: number, camera: THREE.Camera, bob: number, moving: number, torchLight: number): void {
    // follow the camera
    this.root.position.copy(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    // walking sway
    const sx = Math.cos(bob) * 0.012 * moving;
    const sy = Math.abs(Math.sin(bob)) * 0.02 * moving;
    this.torchHolder.position.set(-0.36 - sx, -0.74 + sy, -0.6);
    const fists = this.kind === 'fists';
    let wx = (fists ? 0.3 : 0.33) + sx;
    let wy = (fists ? -0.36 : -0.56) + sy;
    let wz = fists ? -0.52 : -0.6;

    if (this.swingT >= 0) {
      this.swingT += dt;
      const p = this.swingT / this.swingDur;
      if (p >= 1) this.swingT = -1;
      if (fists) {
        // jab forward and back
        const k = p < 0.35 ? p / 0.35 : Math.max(0, 1 - (p - 0.35) / 0.65);
        wz -= k * 0.32;
        wx -= k * 0.12;
        wy += k * 0.06;
      } else {
        // wind-up, strike across, recover
        let a: THREE.Euler;
        let b: THREE.Euler;
        let k: number;
        if (p < 0.3) {
          a = REST;
          b = WINDUP;
          k = p / 0.3;
        } else if (p < 0.55) {
          a = WINDUP;
          b = STRIKE;
          k = (p - 0.3) / 0.25;
        } else {
          a = STRIKE;
          b = REST;
          k = (p - 0.55) / 0.45;
        }
        k = k * k * (3 - 2 * k);
        this.q0.setFromEuler(a);
        this.q1.setFromEuler(b);
        this.qa.slerpQuaternions(this.q0, this.q1, Math.min(1, k));
        this.weaponHolder.quaternion.copy(this.qa);
        wx -= Math.sin(Math.min(1, p) * Math.PI) * 0.12;
      }
    } else if (!fists) {
      // holding Attack draws the weapon back toward the wind-up pose
      if (this.charge > 0) {
        this.q0.setFromEuler(REST);
        this.q1.setFromEuler(WINDUP);
        this.qa.slerpQuaternions(this.q0, this.q1, Math.min(1, this.charge) * 0.9);
        this.weaponHolder.quaternion.copy(this.qa);
        wy += this.charge * 0.05;
      } else this.weaponHolder.setRotationFromEuler(REST);
    } else if (this.charge > 0) {
      wz += this.charge * 0.08;
    }
    this.weaponHolder.position.set(wx, wy, wz);

    // light the hands from the torch flame
    this.torch.flameAnchor.getWorldPosition(this.flameLocal);
    this.light.position.copy(this.flameLocal);
    this.light.intensity = 5 * torchLight;
    this.scene.updateMatrixWorld();
  }
}
