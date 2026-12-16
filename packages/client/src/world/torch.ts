import { fireGeometry, fireMaterial } from '../render/fire';
import * as THREE from 'three';

/**
 * The player's hand torch. Used both as the first-person view model (drawn on top of the
 * world so it never clips into walls, §8.5) and as the prop in the TPP character's hand.
 */
export class HandTorch {
  readonly group = new THREE.Group();
  /** Where the light source sits (world position read each frame). */
  readonly flameAnchor = new THREE.Object3D();
  private flame: THREE.Mesh;
  private inner: THREE.Mesh;
  private glow: THREE.Sprite;
  private fire: THREE.ShaderMaterial;
  /** Fake-glow strength: lower when real bloom is on. */
  private glowK = 1;
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];

  constructor(glowTex: THREE.Texture, opts: { viewModel: boolean }) {
    const overlay = opts.viewModel;
    const mat = (m: THREE.Material) => {
      if (overlay) {
        m.depthTest = false;
        m.depthWrite = false;
      }
      this.materials.push(m);
      return m;
    };
    const geo = <T extends THREE.BufferGeometry>(g: T) => {
      this.geometries.push(g);
      return g;
    };
    const stick = new THREE.Mesh(
      geo(new THREE.CylinderGeometry(0.028, 0.022, 0.5, 7).translate(0, 0.25, 0)),
      mat(new THREE.MeshLambertMaterial({ color: 0x5a3b22 })),
    );
    const wrap = new THREE.Mesh(
      geo(new THREE.CylinderGeometry(0.05, 0.04, 0.12, 7).translate(0, 0.5, 0)),
      mat(new THREE.MeshLambertMaterial({ color: 0x2a1d14 })),
    );
    // animated fire (shader quad); the inner cone stays as a hot core on Low
    this.fire = fireMaterial(0xff4208, 0xffc860);
    this.flame = new THREE.Mesh(geo(fireGeometry(0.26, 0.46)), mat(this.fire));
    this.flame.frustumCulled = false;
    this.inner = new THREE.Mesh(
      geo(new THREE.ConeGeometry(0.04, 0.16, 6).translate(0, 0.08, 0)),
      mat(new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false })),
    );
    this.flame.position.y = this.inner.position.y = 0.55;
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffb070,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    if (overlay) glowMat.depthTest = false;
    this.materials.push(glowMat);
    this.glow = new THREE.Sprite(glowMat);
    this.glow.scale.setScalar(0.9);
    this.glow.position.y = 0.65;
    this.flameAnchor.position.y = 0.72;
    this.group.add(stick, wrap, this.flame, this.inner, this.glow, this.flameAnchor);

    if (overlay) {
      // a simple gloved hand gripping the torch
      const hand = new THREE.Mesh(
        geo(new THREE.BoxGeometry(0.11, 0.12, 0.13).translate(0, 0.12, 0)),
        mat(new THREE.MeshLambertMaterial({ color: 0x3b2c22 })),
      );
      const sleeve = new THREE.Mesh(
        geo(new THREE.BoxGeometry(0.12, 0.12, 0.22).translate(0, 0.04, 0.14)),
        mat(new THREE.MeshLambertMaterial({ color: 0x4a2a1a })),
      );
      this.group.add(hand, sleeve);
      let order = 20;
      for (const o of [sleeve, hand, stick, wrap, this.flame, this.inner, this.glow]) o.renderOrder = order++;
    }
  }

  /** Fuel: 1 = full flame, shrinking in the last minute, 0 = burnt out (only embers glow, §9.4). */
  level = 1;

  update(time: number): void {
    const lit = this.level > 0;
    this.flame.visible = lit;
    this.inner.visible = lit && this.glowK === 1;
    const f = 0.85 + Math.sin(time * 14) * 0.08 + Math.sin(time * 27.3) * 0.07;
    const k = 0.55 + 0.45 * Math.min(1, this.level);
    this.flame.scale.set((1 + (f - 1) * 0.3) * k, (0.9 + (f - 0.85) * 0.6) * k, 1);
    this.inner.scale.set(k * 0.8, (0.9 + (f - 0.85)) * k * 0.8, k * 0.8);
    const glow = this.glow.material;
    if (lit) {
      glow.color.setHex(0xffb070);
      glow.opacity = (0.75 + (f - 0.85) * 1.2) * (0.6 + 0.4 * Math.min(1, this.level)) * this.glowK;
      this.glow.scale.setScalar((this.glowK < 1 ? 0.55 : 0.9) * k);
    } else {
      glow.color.setHex(0xff4a1a);
      glow.opacity = 0.3 + Math.sin(time * 3) * 0.06;
      this.glow.scale.setScalar(0.28);
    }
  }

  /**
   * With real bloom on, the fake glow sprite would double up into a big blurry ball:
   * dim it and push the flame into HDR so bloom makes a tight, hot glow instead.
   */
  setBloom(on: boolean): void {
    this.glowK = on ? 0.3 : 1;
    this.fire.uniforms.intensity.value = on ? 2.4 : 1.6;
    (this.inner.material as THREE.MeshBasicMaterial).color.setHex(0xffe08a).multiplyScalar(on ? 2.2 : 1);
  }

  dispose(): void {
    this.materials.forEach((m) => m.dispose());
    this.geometries.forEach((g) => g.dispose());
  }
}
