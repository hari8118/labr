import * as THREE from 'three';
import type { WeaponKind } from '@ld/shared';
import { Avatar } from './Avatar';
import { Models } from '../assets/Models';
import type { HandTorch } from '../world/torch';
import type { ItemArt } from '../world/ItemArt';

/**
 * The player's body for third person (§8.5): the KayKit hooded rogue (CC0), with the torch
 * in the left hand and the current weapon in the right.
 */
export class PlayerAvatar {
  readonly avatar: Avatar;
  private handR: THREE.Object3D;
  private handL: THREE.Object3D;
  private weapon: THREE.Object3D | null = null;
  private weaponKind: WeaponKind = 'fists';
  /** A one-shot animation (attack, hit, pickup) is playing; locomotion waits. */
  private lock = 0;
  private dead = false;
  private shield: THREE.Object3D | null = null;

  constructor(
    models: Models,
    private art: ItemArt,
    torch: HandTorch,
  ) {
    const model = models.character('player');
    this.avatar = new Avatar(model, models.clips);
    this.handR = Models.bone(model, 'handslotr') ?? model;
    this.handL = Models.bone(model, 'handslotl') ?? model;
    model.updateMatrixWorld(true);
    // our props are built in meters: undo the model's scale on the hand
    const s = 1 / this.handL.getWorldScale(new THREE.Vector3()).x;
    torch.group.scale.setScalar(s * 0.85);
    torch.group.rotation.set(0.25, 0, 0);
    this.handL.add(torch.group);
    this.avatar.play('idle', { fade: 0 });
  }

  get root(): THREE.Group {
    return this.avatar.root;
  }

  setWeapon(kind: WeaponKind): void {
    if (kind === this.weaponKind && (this.weapon || kind === 'fists')) return;
    this.weaponKind = kind;
    if (this.weapon) {
      this.art.release(this.weapon);
      this.weapon.removeFromParent();
      this.weapon = null;
    }
    if (kind === 'fists') return;
    const mesh = this.art.mesh(kind);
    const s = 1 / this.handR.getWorldScale(new THREE.Vector3()).x;
    if (kind === 'sword') {
      // KayKit swords are made for this hand bone already
      mesh.scale.multiplyScalar(s);
    } else mesh.scale.setScalar(s);
    this.weapon = mesh;
    this.handR.add(mesh);
  }

  /** A raised Wooden Shield on the left arm (the torch is put away). */
  setShield(on: boolean): void {
    if (on === !!this.shield) return;
    if (on) {
      const mesh = this.art.mesh('shield');
      const s = 1 / this.handL.getWorldScale(new THREE.Vector3()).x;
      mesh.scale.setScalar(s);
      mesh.rotation.set(0, 0, Math.PI / 2);
      mesh.position.set(0.1 * s, 0.1 * s, 0);
      this.handL.add(mesh);
      this.shield = mesh;
    } else if (this.shield) {
      this.art.release(this.shield);
      this.shield.removeFromParent();
      this.shield = null;
    }
  }

  attack(kind: WeaponKind, duration: number, heavy = false): void {
    const clip = kind === 'fists' ? 'punch' : heavy ? 'heavyChop' : 'chop';
    const len = this.avatar.duration(clip);
    this.avatar.play(clip, { once: true, fade: 0.06, restart: true, timeScale: Math.max(1, (len * 0.8) / duration) });
    this.lock = duration;
  }

  oneShot(clip: 'hit' | 'pickup' | 'throw' | 'use' | 'interact', seconds: number): void {
    if (this.dead) return;
    this.avatar.play(clip, { once: true, fade: 0.08, restart: true, timeScale: Math.max(1, this.avatar.duration(clip) / seconds) });
    this.lock = seconds;
  }

  die(): void {
    this.dead = true;
    this.avatar.play('death', { once: true, fade: 0.15 });
  }

  revive(): void {
    this.dead = false;
    this.lock = 0;
    this.avatar.play('idle', { fade: 0.2 });
  }

  /** A jump: the leap clip, held for the time in the air. */
  jump(seconds: number): void {
    if (this.dead) return;
    this.avatar.play('leap', { once: true, fade: 0.06, restart: true, timeScale: Math.max(0.8, this.avatar.duration('leap') / seconds) });
    this.lock = seconds;
  }

  update(dt: number, x: number, z: number, yaw: number, speed: number, sprinting: boolean, backwards: boolean, crouching = false, y = 0): void {
    const r = this.avatar.root;
    r.position.set(x, y, z);
    r.rotation.y = yaw + Math.PI; // KayKit faces +Z
    if (!this.dead) {
      if (this.lock > 0) this.lock -= dt;
      else if (speed < 0.3) this.avatar.play('idle');
      else if (crouching) this.avatar.play('sneak', { timeScale: Math.max(0.5, speed / 1.6) });
      else if (backwards) this.avatar.play('walkBack', { timeScale: speed / 2.4 });
      else if (sprinting) this.avatar.play('run', { timeScale: speed / 5.6 });
      else this.avatar.play('walk', { timeScale: speed / 3.0 });
    }
    this.avatar.update(dt);
  }
}
