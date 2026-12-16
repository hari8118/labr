import * as THREE from 'three';
import { EYE_HEIGHT, raycastWalls, WALL_H, type Maze } from '@ld/shared';
import type { Player } from '../entities/Player';

export type CameraMode = 'fpp' | 'tpp';

/** Below this width/height the field of view widens (portrait tablets). */
const MIN_ASPECT = 1.5;
const TPP = { right: 0.6, height: 1.8, back: 2.6, fov: 70, pad: 0.25 };

/**
 * First-person / third-person camera with a 0.3 s blend (§8.5).
 * TPP uses a spring arm checked against the maze grid so it never enters a wall.
 */
export class CameraRig {
  mode: CameraMode;
  /** 0 = first person, 1 = third person. */
  blend: number;
  shoulder = 1;
  headBob = true;
  fppFov = 75;
  /** Distance from the TPP pivot to the camera (for fading the character). */
  armLength = TPP.back;
  private armK = 1;
  private fppPos = new THREE.Vector3();
  private tppPos = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    mode: CameraMode,
  ) {
    this.mode = mode;
    this.blend = mode === 'tpp' ? 1 : 0;
  }

  toggle(): CameraMode {
    this.mode = this.mode === 'fpp' ? 'tpp' : 'fpp';
    return this.mode;
  }

  swapShoulder(): void {
    this.shoulder = -this.shoulder;
  }

  pitchLimits(): [number, number] {
    return this.mode === 'tpp' ? [-1.0, 0.85] : [-1.35, 1.35];
  }

  private kickK = 0;
  /** Widen the view for a moment (speed feel): 0.06 = 6% wider. */
  kick(k: number): void {
    this.kickK = Math.max(this.kickK, k);
  }

  update(dt: number, p: Player, maze: Maze): void {
    const target = this.mode === 'tpp' ? 1 : 0;
    this.blend += Math.sign(target - this.blend) * Math.min(Math.abs(target - this.blend), dt / 0.3);
    const t = this.blend * this.blend * (3 - 2 * this.blend);

    // first person
    const moving = Math.min(1, p.speed / 3.5);
    const bobY = this.headBob ? Math.abs(Math.sin(p.bob)) * 0.05 * moving : 0;
    const bobX = this.headBob ? Math.cos(p.bob) * 0.025 * moving : 0;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    this.fppPos.set(p.x + cos * bobX, EYE_HEIGHT - p.eyeDrop + p.y + bobY, p.z - sin * bobX);

    // third person: pivot above the player, arm pointing back along the view direction
    const cp = Math.cos(p.pitch);
    this.dir.set(-sin * cp, Math.sin(p.pitch), -cos * cp);
    const px = p.x;
    const pz = p.z;
    const desiredX = px - this.dir.x * TPP.back + cos * TPP.right * this.shoulder;
    const desiredZ = pz - this.dir.z * TPP.back - sin * TPP.right * this.shoulder;
    const desiredY = TPP.height - p.eyeDrop * 0.6 + p.y * 0.6 - this.dir.y * TPP.back + 0.1;
    const hx = desiredX - px;
    const hz = desiredZ - pz;
    const hl = Math.hypot(hx, hz);
    let k = 1;
    if (hl > 1e-3) {
      const hit = raycastWalls(maze, px, pz, hx / hl, hz / hl, hl + TPP.pad);
      k = Math.max(0, Math.min(1, (hit - TPP.pad) / hl));
    }
    // pull in fast, ease back out slowly
    this.armK += (k - this.armK) * (k < this.armK ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 5));
    this.tppPos.set(
      px + hx * this.armK,
      Math.min(WALL_H - 0.3, Math.max(0.4, TPP.height + (desiredY - TPP.height) * this.armK)),
      pz + hz * this.armK,
    );
    this.armLength = Math.hypot(hx * this.armK, hz * this.armK);

    this.camera.position.lerpVectors(this.fppPos, this.tppPos, t);
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    // a short FOV punch (dash, explosions) that eases back
    this.kickK = Math.max(0, this.kickK - dt * 0.35);
    let fov = (this.fppFov + (TPP.fov - this.fppFov) * t) * (1 + this.kickK);
    // narrow screens (a tablet held upright, a square foldable): keep the side-to-side view of a
    // 3:2 screen instead of zooming in, by widening the vertical angle (capped at 100°)
    const aspect = this.camera.aspect;
    if (aspect < MIN_ASPECT) {
      const half = Math.atan((Math.tan((fov * Math.PI) / 360) * MIN_ASPECT) / aspect);
      fov = Math.min(100, (half * 360) / Math.PI);
    }
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
