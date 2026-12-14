import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ItemKind } from '@ld/shared';
import type { Models } from '../assets/Models';
import type { Preset } from '../render/presets';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';

type Part = { geo: THREE.BufferGeometry; color: number; emissive?: number };

/**
 * Low-poly item models (bat, fire stick, medkit, herbs, torch, rune) plus KayKit props
 * (sword, bomb). Every model is built along +Y from its grip at the origin, in meters,
 * so the same mesh works lying on the floor, in a character's hand and in first person.
 */
export class ItemArt {
  private geos = new Map<string, Part[]>();
  private worldMats = new Map<string, THREE.Material>();
  private vmMats = new Map<string, THREE.Material>();
  private preset!: Preset;

  constructor(
    private models: Models,
    private mask: LightMask,
    readonly glowTex: THREE.Texture,
  ) {
    const cyl = (rt: number, rb: number, h: number, y: number, seg = 8) =>
      new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, y + h / 2, 0);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
      new THREE.BoxGeometry(w, h, d).translate(x, y, z);

    this.geos.set('bat', [
      // grip tape, a tapered ash barrel, a darker end cap and the knob
      { geo: cyl(0.026, 0.024, 0.24, -0.05), color: 0x1c1a1a },
      { geo: mergeGeometries([cyl(0.046, 0.027, 0.5, 0.19), cyl(0.051, 0.046, 0.14, 0.69)])!, color: 0x7a5130 },
      { geo: new THREE.SphereGeometry(0.051, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1).translate(0, 0.83, 0), color: 0x4a2f1a },
      { geo: cyl(0.04, 0.034, 0.03, -0.08), color: 0x2a2626 },
    ]);
    this.geos.set('firestick', [
      { geo: cyl(0.026, 0.022, 0.62, -0.08), color: 0x4a301c },
      { geo: cyl(0.045, 0.034, 0.12, 0.5), color: 0x2a1a10 },
      { geo: new THREE.ConeGeometry(0.05, 0.16, 6).translate(0, 0.7, 0), color: 0xff7a1a, emissive: 0xff5a10 },
    ]);
    this.geos.set('torch', [
      { geo: cyl(0.028, 0.022, 0.5, -0.05), color: 0x5a3b22 },
      { geo: cyl(0.05, 0.04, 0.12, 0.43), color: 0x2a1d14 },
    ]);
    this.geos.set('medkit', [
      { geo: box(0.3, 0.16, 0.22, 0, 0.08, 0), color: 0xd8d2c4 },
      { geo: mergeGeometries([box(0.16, 0.012, 0.05, 0, 0.166, 0), box(0.05, 0.012, 0.16, 0, 0.166, 0)])!, color: 0xc0201c, emissive: 0x500806 },
      { geo: box(0.1, 0.03, 0.03, 0, 0.175, -0.09), color: 0x403830 },
    ]);
    const leaf = (a: number, tilt: number) =>
      new THREE.ConeGeometry(0.035, 0.26, 4).translate(0, 0.13, 0).rotateZ(tilt).rotateY(a);
    this.geos.set('herbs', [
      { geo: mergeGeometries([leaf(0, 0.25), leaf(2.1, 0.3), leaf(4.2, 0.2), leaf(1, 0.05)])!, color: 0x4f8a3a },
      { geo: cyl(0.03, 0.03, 0.04, 0.02), color: 0xb89a6a },
    ]);
    this.geos.set('rune', [
      { geo: new THREE.OctahedronGeometry(0.15, 0).scale(1, 1.4, 1).translate(0, 0.21, 0), color: 0x7d8aa6, emissive: 0x2050ff },
    ]);
    // ---- new items: simple shapes, sized like the real thing ----
    this.geos.set('flare', [
      { geo: cyl(0.03, 0.03, 0.28, 0), color: 0xb0201a },
      { geo: cyl(0.032, 0.032, 0.05, 0.28), color: 0xe8e0d0 },
      { geo: cyl(0.012, 0.012, 0.04, 0.33), color: 0xff6040, emissive: 0xc02010 },
    ]);
    this.geos.set('flint', [
      { geo: new THREE.DodecahedronGeometry(0.08, 0).scale(1.2, 0.7, 0.9).translate(0, 0.06, 0), color: 0x6e6f73 },
      { geo: box(0.16, 0.025, 0.04, 0.12, 0.02, 0.05), color: 0xb8bcc4 },
    ]);
    const lens = (x: number) => new THREE.CylinderGeometry(0.045, 0.05, 0.06, 12).rotateX(Math.PI / 2).translate(x, 0.06, 0);
    this.geos.set('goggles', [
      { geo: mergeGeometries([lens(-0.055), lens(0.055)])!, color: 0x2a2e2a },
      { geo: mergeGeometries([new THREE.CircleGeometry(0.038, 12).translate(-0.055, 0.06, 0.031), new THREE.CircleGeometry(0.038, 12).translate(0.055, 0.06, 0.031)])!, color: 0x2a8a3a, emissive: 0x1a9a2a },
      { geo: new THREE.TorusGeometry(0.1, 0.01, 4, 16, Math.PI).rotateX(Math.PI / 2).translate(0, 0.06, -0.02), color: 0x1a1a1a },
    ]);
    this.geos.set('chalk', [
      { geo: cyl(0.014, 0.014, 0.1, 0, 6).rotateZ(Math.PI / 2).translate(0, 0.015, 0), color: 0xf2efe6, emissive: 0x303030 },
      { geo: cyl(0.014, 0.014, 0.1, 0, 6).rotateZ(Math.PI / 2).rotateY(0.6).translate(0.02, 0.015, 0.04), color: 0xf2efe6, emissive: 0x303030 },
    ]);
    this.geos.set('compass', [
      { geo: cyl(0.07, 0.07, 0.025, 0, 16), color: 0xa88a3a },
      { geo: new THREE.CircleGeometry(0.058, 16).rotateX(-Math.PI / 2).translate(0, 0.026, 0), color: 0xe8e0c8 },
      { geo: new THREE.ConeGeometry(0.012, 0.09, 4).rotateX(-Math.PI / 2).scale(1, 0.3, 1).translate(0, 0.03, 0), color: 0xc0201c, emissive: 0x400808 },
    ]);
    this.geos.set('mapscroll', [
      { geo: cyl(0.035, 0.035, 0.26, 0, 10).rotateZ(Math.PI / 2).translate(0.13, 0.035, 0), color: 0xd8c8a0 },
      { geo: cyl(0.012, 0.012, 0.3, 0, 6).rotateZ(Math.PI / 2).translate(0.15, 0.035, 0), color: 0x5a3b22 },
      { geo: cyl(0.037, 0.037, 0.02, 0, 10).rotateZ(Math.PI / 2).translate(0.01, 0.035, 0), color: 0x8a2a1a },
    ]);
    this.geos.set('satchel', [
      { geo: box(0.3, 0.22, 0.14, 0, 0.11, 0), color: 0x6a4428 },
      { geo: box(0.31, 0.1, 0.15, 0, 0.18, 0.005), color: 0x553620 },
      { geo: box(0.04, 0.05, 0.02, 0, 0.13, 0.08), color: 0xb89a4a },
    ]);
    this.geos.set('vest', [
      { geo: box(0.42, 0.06, 0.34, 0, 0.03, 0), color: 0x6a4a30 },
      { geo: box(0.12, 0.065, 0.34, 0, 0.032, 0.0), color: 0x4a3220 },
      { geo: box(0.36, 0.066, 0.02, 0, 0.033, -0.1), color: 0x3a2618 },
    ]);
    this.geos.set('shield', [
      { geo: cyl(0.34, 0.34, 0.04, 0, 20), color: 0x7a5530 },
      { geo: new THREE.TorusGeometry(0.34, 0.022, 4, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0), color: 0x6a6c70 },
      { geo: new THREE.SphereGeometry(0.07, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.04, 0), color: 0x8a8c90 },
    ]);
    this.geos.set('phoenix', [
      { geo: new THREE.ConeGeometry(0.04, 0.34, 6).scale(1, 1, 0.25).rotateZ(Math.PI / 2).translate(0.17, 0.03, 0), color: 0xff6a1a, emissive: 0xc03a08 },
      { geo: cyl(0.006, 0.006, 0.36, 0, 4).rotateZ(Math.PI / 2).translate(0.18, 0.035, 0), color: 0xffd080, emissive: 0x806020 },
    ]);
    this.geos.set('lore', [
      { geo: box(0.3, 0.42, 0.08, 0, 0.21, 0), color: 0x6e7074 },
      { geo: box(0.16, 0.2, 0.01, 0, 0.24, 0.045), color: 0x7aa0ff, emissive: 0x2a50c0 },
    ]);
    this.geos.set('fist', [
      { geo: box(0.1, 0.1, 0.12, 0, 0.05, 0), color: 0x3b2c22 },
      { geo: box(0.11, 0.11, 0.24, 0, 0.05, 0.16), color: 0x3a2318 },
    ]);
  }

  setPreset(preset: Preset): void {
    this.preset = preset;
    this.worldMats.forEach((m) => m.dispose());
    this.worldMats.clear();
  }

  private mat(color: number, emissive: number | undefined, viewModel: boolean): THREE.Material {
    const key = `${color}|${emissive ?? 0}`;
    const cache = viewModel ? this.vmMats : this.worldMats;
    let m = cache.get(key);
    if (!m) {
      if (viewModel) {
        m = new THREE.MeshLambertMaterial({ color, emissive: emissive ?? 0 });
      } else {
        m =
          this.preset.material === 'lambert'
            ? new THREE.MeshLambertMaterial({ color, emissive: emissive ?? 0 })
            : new THREE.MeshPhongMaterial({ color, emissive: emissive ?? 0, shininess: 12 });
        patchMazeMaterial(m, this.mask);
      }
      cache.set(key, m);
    }
    return m;
  }

  /** A model of the item. viewModel = first-person hands (unpatched materials, own scene). */
  mesh(kind: ItemKind | 'fist', viewModel = false): THREE.Object3D {
    if (kind === 'sword') return this.vmProp(this.models.prop('sword', 0.95), viewModel);
    if (kind === 'grenade') {
      const g = new THREE.Group();
      g.add(this.vmProp(this.models.prop('bomb', 0.2), viewModel));
      return g;
    }
    const g = new THREE.Group();
    for (const p of this.geos.get(kind) ?? this.geos.get('torch')!) {
      g.add(new THREE.Mesh(p.geo, this.mat(p.color, p.emissive, viewModel)));
    }
    return g;
  }

  /** First-person props get plain lit materials: the maze light mask means nothing in the hands' own scene. */
  private vmProp(obj: THREE.Object3D, viewModel: boolean): THREE.Object3D {
    if (!viewModel) return obj;
    obj.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshLambertMaterial;
      const key = `prop|${src.name}`;
      let m = this.vmMats.get(key);
      if (!m) {
        // the knight atlas reads warm under torchlight; cool it so the blade looks like steel
        const color = src.name === 'knight_texture' ? 0xa8b8d4 : 0xffffff;
        m = new THREE.MeshPhongMaterial({ map: src.map ?? null, color, emissive: 0x3a3632, emissiveMap: src.map ?? null, shininess: 40, specular: 0x6a645a });
        this.vmMats.set(key, m);
      }
      mesh.material = m;
    });
    return obj;
  }

  /** A stone chest for the Cache Nooks (§4.3): a base and a lid that opens (child named "lid"). */
  chest(): THREE.Group {
    const g = new THREE.Group();
    const stone = this.mat(0x5d5f63, undefined, false);
    const band = this.mat(0x8a6a3a, undefined, false);
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.7).translate(0, 0.275, 0), stone);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.74).translate(0, 0.5, 0), band);
    const lid = new THREE.Group();
    lid.name = 'lid';
    lid.position.set(0, 0.55, -0.35);
    lid.add(new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 0.72).translate(0, 0.09, 0.36), stone));
    lid.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.05).translate(0, 0.02, 0.73), band));
    g.add(base, trim, lid);
    return g;
  }

  /** Forget a mesh made by mesh() (its KayKit props no longer need material updates). */
  release(obj: THREE.Object3D): void {
    obj.traverse((c) => this.models.release(c));
  }

  /** A soft additive glow sprite (item glints, rune light). */
  glow(color: number, size: number): THREE.Sprite {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    s.scale.setScalar(size);
    return s;
  }
}
