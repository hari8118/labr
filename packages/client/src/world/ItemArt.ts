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
