import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Preset } from '../render/presets';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';

/** CC0 models by Kay Lousberg (KayKit), built by tools/build-models.mjs (see ASSETS.md). */
export type CharacterName = 'player' | 'skel_minion' | 'skel_rogue' | 'skel_warrior' | 'mage' | 'barbarian' | 'rogue';
export type PropName = 'sword' | 'bomb' | 'skelBlade' | 'skelAxe' | 'crossbow';

const CHARACTERS: CharacterName[] = ['player', 'skel_minion', 'skel_rogue', 'skel_warrior', 'mage', 'barbarian', 'rogue'];
/**
 * Height in meters of each model's bounding box (before a monster's own scale): the hat and
 * staff count, so the witch and brute boxes are taller than their bodies.
 */
export const HEIGHT: Record<CharacterName, number> = {
  player: 1.78,
  skel_minion: 1.7,
  skel_rogue: 1.72,
  skel_warrior: 1.75,
  mage: 2.15,
  barbarian: 1.95,
  rogue: 1.75,
};

interface Template {
  scene: THREE.Group;
  scale: number;
}

/**
 * Loads every model once, keeps one material set per quality preset, and hands out
 * cheap clones (skeleton + shared geometry and materials).
 */
export class Models {
  readonly clips = new Map<string, THREE.AnimationClip>();
  private templates = new Map<CharacterName, Template>();
  private props = new Map<PropName, THREE.Object3D>();
  /** Original texture per material name, so materials can be rebuilt per preset. */
  private textures = new Map<string, THREE.Texture | null>();
  private materials = new Map<string, THREE.Material>();
  private preset: Preset | null = null;
  /** Clones in use, so a preset change reaches them too. */
  private live = new Set<THREE.Object3D>();

  constructor(private mask: LightMask) {}

  async load(onProgress?: (done: number, total: number) => void): Promise<void> {
    const loader = new GLTFLoader();
    // decode textures through <img> rather than fetch(): some hosts' security policy allows blob: images
    // but not fetching them, and on a phone the cost is the same for these few small textures
    loader.register((parser) => {
      parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
      return { name: 'ld_img_textures' };
    });
    const files = ['anims', ...CHARACTERS, 'props'];
    let done = 0;
    const results = await Promise.all(
      files.map((f) =>
        fetchModel(loader, f).then((g) => {
          onProgress?.(++done, files.length);
          return [f, g] as const;
        }),
      ),
    );
    for (const [name, gltf] of results) {
      if (name === 'anims') {
        for (const clip of gltf.animations) this.clips.set(clip.name, clip);
      } else if (name === 'props') {
        for (const child of [...gltf.scene.children]) this.props.set(child.name as PropName, child);
      } else {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(scene);
        const h = Math.max(0.1, box.max.y - box.min.y);
        this.templates.set(name as CharacterName, { scene, scale: HEIGHT[name as CharacterName] / h });
      }
    }
    // remember original textures for material rebuilding
    const scan = (o: THREE.Object3D) =>
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mesh.userData.matName = mat.name || 'default';
        if (!this.textures.has(mesh.userData.matName)) this.textures.set(mesh.userData.matName, mat.map ?? null);
      });
    this.templates.forEach((t) => scan(t.scene));
    this.props.forEach((p) => scan(p));
  }

  /** Swap every model to materials that match the quality preset (§20.2). */
  setPreset(preset: Preset): void {
    if (this.preset === preset) return;
    this.preset = preset;
    this.materials.forEach((m) => m.dispose());
    this.materials.clear();
    const apply = (o: THREE.Object3D) =>
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (mesh.isMesh) mesh.material = this.material(mesh.userData.matName as string);
      });
    this.templates.forEach((t) => apply(t.scene));
    this.props.forEach((p) => apply(p));
    this.live.forEach((o) =>
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        // only the model's own meshes: props attached later (shield, weapon) bring their own materials
        if (mesh.isMesh && !mesh.userData.ownMaterial && typeof mesh.userData.matName === 'string')
          mesh.material = this.material(mesh.userData.matName);
      }),
    );
  }

  /** Stop tracking a clone (call when it is removed from the scene). */
  release(obj: THREE.Object3D): void {
    this.live.delete(obj);
  }

  private material(name: string): THREE.Material {
    let m = this.materials.get(name);
    if (m) return m;
    const map = this.textures.get(name) ?? null;
    if (name.startsWith('flat:')) {
      // the procedural monsters (spider, rabbit): plain colours, lit like everything else
      const color = parseInt(name.slice(5), 16);
      const p = this.preset!;
      m =
        p.material === 'standard'
          ? new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 })
          : p.material === 'phong'
            ? new THREE.MeshPhongMaterial({ color, shininess: 6, specular: 0x111111 })
            : new THREE.MeshLambertMaterial({ color });
      patchMazeMaterial(m, this.mask);
    } else if (name === 'Glow') {
      // skeleton eyes: glow in the dark (tinted per monster at clone time)
      m = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    } else {
      const p = this.preset!;
      // the hero glows faintly so you can always read your own body in the dark;
      // bone-white skeletons are toned down so the torch doesn't blow them out up close
      const hero = name.startsWith('rogue');
      const color = name === 'skeleton' ? 0x9c9890 : 0xffffff;
      const emissive = hero ? 0x3c3229 : 0x000000;
      const emissiveMap = hero ? map : null;
      m =
        p.material === 'standard'
          ? new THREE.MeshStandardMaterial({ map, color, emissive, emissiveMap, roughness: 0.85, metalness: 0 })
          : p.material === 'phong'
            ? new THREE.MeshPhongMaterial({ map, color, emissive, emissiveMap, shininess: 8, specular: 0x111111 })
            : new THREE.MeshLambertMaterial({ map, color, emissive, emissiveMap });
      patchMazeMaterial(m, this.mask);
    }
    m.name = name;
    this.materials.set(name, m);
    return m;
  }

  /** A new animated character, scaled to its real height, feet at y = 0. */
  character(name: CharacterName, eyes?: number): THREE.Object3D {
    const t = this.templates.get(name)!;
    const obj = cloneSkinned(t.scene);
    obj.scale.setScalar(t.scale);
    obj.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned bounds are wrong once animated; we cull by distance
      if (eyes !== undefined && mesh.userData.matName === 'Glow') {
        mesh.material = new THREE.MeshBasicMaterial({ color: eyes, fog: false });
        mesh.userData.ownMaterial = true;
      }
    });
    this.live.add(obj);
    return obj;
  }

  /** Track a procedural body so it gets preset-matching materials now and on every preset change. */
  adopt(obj: THREE.Object3D): void {
    obj.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh && !mesh.userData.ownMaterial && typeof mesh.userData.matName === 'string') {
        (mesh.material as THREE.Material).dispose();
        mesh.material = this.material(mesh.userData.matName);
      }
    });
    this.live.add(obj);
  }

  /** Two glowing eyes on a character without them (the witch, mummy and brute). */
  eyes(obj: THREE.Object3D, color: number, spread = 0.2): void {
    const head = Models.bone(obj, 'head');
    if (!head) return;
    const geo = new THREE.SphereGeometry(0.075, 8, 6);
    // HDR colour: the bloom pass turns these into glowing eyes in the dark (tone mapping keeps them in range on Low)
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), fog: false });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(geo, mat);
      e.position.set(s * spread, 0.36, 0.5);
      e.scale.set(1, 0.7, 0.5);
      e.userData.ownMaterial = true;
      e.frustumCulled = false;
      head.add(e);
    }
  }

  /** Give a character its own tinted copy of the shared materials (the pale-stone Warden). */
  tint(obj: THREE.Object3D, color: number, opts: { bandages?: boolean } = {}): void {
    const c3 = new THREE.Color(color);
    obj.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.ownMaterial || typeof mesh.userData.matName !== 'string') return;
      const src = this.material(mesh.userData.matName as string) as THREE.MeshLambertMaterial;
      const m = src.clone();
      m.color.multiply(c3);
      patchMazeMaterial(m, this.mask, { bandages: opts.bandages });
      mesh.material = m;
      mesh.userData.ownMaterial = true;
    });
  }

  /** A prop scaled so its longest side is `size` meters (or KayKit units if size is omitted). */
  prop(name: PropName, size?: number): THREE.Object3D {
    const p = this.props.get(name)!.clone(true);
    p.position.set(0, 0, 0);
    p.quaternion.identity();
    p.scale.setScalar(1);
    if (size) {
      const s = new THREE.Box3().setFromObject(p).getSize(new THREE.Vector3());
      p.scale.setScalar(size / Math.max(s.x, s.y, s.z, 1e-3));
    }
    this.live.add(p);
    return p;
  }

  /** The bone that holds items, e.g. 'handslotr' (glTF names lose their dots in three.js). */
  static bone(root: THREE.Object3D, name: 'handslotr' | 'handslotl' | 'head'): THREE.Object3D | undefined {
    return root.getObjectByName(name);
  }
}

/**
 * The app loads ./models/NAME.glb. Web hosts that can't serve .glb get ./models/NAME.json instead,
 * {"glb": "<base64>"} made by tools/glb-to-json.mjs: fetched as the page's own file and parsed here,
 * so the loader never needs fetch() on data: or blob: addresses.
 */
async function fetchModel(loader: GLTFLoader, name: string) {
  if (__MODEL_EXT__ === 'glb') return loader.loadAsync(`./models/${name}.glb`);
  const res = await fetch(`./models/${name}.json`);
  if (!res.ok) throw new Error(`models/${name}.json: HTTP ${res.status}`);
  const { glb } = (await res.json()) as { glb: string };
  const bin = atob(glb);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return loader.parseAsync(bytes.buffer, './models/');
}
