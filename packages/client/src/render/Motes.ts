import * as THREE from 'three';
import type { WorldDef } from '@ld/shared';

const BOX = 14;
const MAX = 240;

/**
 * Specks drifting in the air around the camera (§6): dust in the catacombs, snow in the crypt,
 * ash and embers in the forge, sparks in the energy fields, spores in the hedge.
 * One draw call; the box wraps around the camera so the air is never empty.
 */
export class Motes {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private seed = new Float32Array(MAX);
  private fall = 0.05;
  private mat: THREE.PointsMaterial;
  private geo = new THREE.BufferGeometry();
  private count = 0;
  /** Share of the world's specks drawn (quality preset). */
  set density(k: number) {
    this.dens = k;
    this.geo.setDrawRange(0, Math.round(Math.min(MAX, this.count) * k));
  }
  private dens = 1;

  constructor(glow: THREE.Texture) {
    for (let i = 0; i < MAX; i++) {
      this.pos[i * 3] = Math.random() * BOX;
      this.pos[i * 3 + 1] = Math.random() * 4.4;
      this.pos[i * 3 + 2] = Math.random() * BOX;
      this.seed[i] = Math.random() * 100;
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({
      map: glow,
      size: 0.05,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  setWorld(w: WorldDef): void {
    this.mat.color.setHex(w.motes.color);
    this.mat.size = w.motes.size * 2.2;
    this.fall = w.motes.fall;
    this.count = w.motes.count;
    this.density = this.dens;
  }

  update(dt: number, cam: THREE.Vector3): void {
    const n = this.geo.drawRange.count === Infinity ? MAX : this.geo.drawRange.count;
    const t = performance.now() / 1000;
    const ox = cam.x - BOX / 2;
    const oz = cam.z - BOX / 2;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const s = this.seed[i];
      // drift: fall (or rise), with a slow sideways sway
      let x = this.pos[k] + Math.sin(t * 0.4 + s) * 0.15 * dt;
      let y = this.pos[k + 1] - this.fall * dt * (0.6 + (s % 1) * 0.8);
      let z = this.pos[k + 2] + Math.cos(t * 0.33 + s) * 0.15 * dt;
      if (y < 0) y += 4.4;
      if (y > 4.4) y -= 4.4;
      // keep each speck inside the box around the camera (wrap)
      x = ((((x - ox) % BOX) + BOX) % BOX) + ox;
      z = ((((z - oz) % BOX) + BOX) % BOX) + oz;
      this.pos[k] = x;
      this.pos[k + 1] = y;
      this.pos[k + 2] = z;
    }
    // upload only the specks in use
    const attr = this.geo.attributes.position as THREE.BufferAttribute;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * 3);
    attr.needsUpdate = true;
  }
}
