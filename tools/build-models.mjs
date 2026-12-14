/**
 * Builds the game's 3D models from the KayKit CC0 character packs (see ASSETS.md).
 *
 *   git clone --depth 1 https://github.com/KayKit-Game-Assets/kaykit-character-pack-adventures-1.0
 *   git clone --depth 1 https://github.com/KayKit-Game-Assets/kaykit-character-pack-skeletons-1.0
 *   KAYKIT=/path/to/folder/with/both node tools/build-models.mjs
 *
 * All KayKit characters share one rig, so the animations are stored once (anims.glb)
 * and every character file holds only its mesh. This keeps the download small.
 */
import { NodeIO } from '@gltf-transform/core';
import { dedup, mergeDocuments, prune, resample } from '@gltf-transform/functions';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = process.env.KAYKIT ?? '/home/user/kaykit-game-assets';
const OUT = new URL('../packages/client/public/models/', import.meta.url).pathname;
const ADV = join(SRC, 'kaykit-character-pack-adventures-1.0/addons/kaykit_character_pack_adventures');
const SKL = join(SRC, 'kaykit-character-pack-skeletons-1.0/addons/kaykit_character_pack_skeletons');

/** Animation clips the game uses, renamed to short names. */
const CLIPS = {
  Idle: 'idle',
  Idle_Combat: 'idleCombat',
  Walking_A: 'walk',
  Walking_Backwards: 'walkBack',
  Walking_D_Skeletons: 'shamble',
  Running_A: 'run',
  Running_C: 'runSkel',
  '1H_Melee_Attack_Chop': 'chop',
  '1H_Melee_Attack_Slice_Horizontal': 'slice',
  '2H_Melee_Attack_Chop': 'heavyChop',
  Unarmed_Melee_Attack_Punch_A: 'punch',
  Hit_A: 'hit',
  Death_A: 'death',
  Death_C_Skeletons: 'collapse',
  Skeletons_Awaken_Standing: 'awaken',
  Spawn_Ground_Skeletons: 'rise',
  PickUp: 'pickup',
  Interact: 'interact',
  Throw: 'throw',
  Use_Item: 'use',
  // the Warden roars before a charge and sits stunned; crouch-walking; a raised shield; floor clear
  Taunt: 'taunt',
  Sit_Floor_Down: 'sitDown',
  Sit_Floor_Idle: 'sitIdle',
  Sit_Floor_StandUp: 'sitUp',
  Walking_C: 'sneak',
  Blocking: 'blocking',
  Cheer: 'cheer',
  // the new monsters: casting, shooting, leaping, dodging
  Spellcast_Shoot: 'cast',
  Spellcast_Summon: 'summon',
  '1H_Ranged_Shoot': 'shoot',
  '1H_Ranged_Aiming': 'aim',
  '2H_Melee_Attack_Spin': 'spin',
  Jump_Full_Short: 'leap',
  Dodge_Backward: 'dodge',
  Walking_B: 'walkB',
  Running_B: 'runB',
  Hit_B: 'hitB',
};

const io = new NodeIO();

/** Disposing an animation leaves its samplers alive (and their data), so drop those too. */
function dropAnimation(a) {
  a.listChannels().forEach((c) => c.dispose());
  a.listSamplers().forEach((s) => s.dispose());
  a.dispose();
}
mkdirSync(OUT, { recursive: true });

async function write(doc, name) {
  await doc.transform(prune(), dedup());
  const path = join(OUT, name);
  await io.write(path, doc);
  console.log(`${name.padEnd(18)} ${(statSync(path).size / 1024).toFixed(0).padStart(5)} KB`);
}

/** Concatenate the primitives of a mesh that share a material (same attribute layout). */
function mergeByMaterial(doc, mesh) {
  const groups = new Map();
  for (const p of mesh.listPrimitives()) {
    const key = p.getMaterial();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const [, prims] of groups) {
    if (prims.length < 2) continue;
    const semantics = prims[0].listSemantics();
    if (!prims.every((p) => p.listSemantics().join() === semantics.join())) continue;
    const merged = doc.createPrimitive().setMaterial(prims[0].getMaterial());
    let offset = 0;
    const indices = [];
    for (const p of prims) {
      const idx = p.getIndices().getArray();
      for (let i = 0; i < idx.length; i++) indices.push(idx[i] + offset);
      offset += p.getAttribute('POSITION').getCount();
    }
    for (const sem of semantics) {
      const parts = prims.map((p) => p.getAttribute(sem));
      const total = parts.reduce((n, a) => n + a.getArray().length, 0);
      const Ctor = parts[0].getArray().constructor;
      const out = new Ctor(total);
      let o = 0;
      for (const a of parts) {
        out.set(a.getArray(), o);
        o += a.getArray().length;
      }
      merged.setAttribute(
        sem,
        doc.createAccessor().setType(parts[0].getType()).setArray(out).setNormalized(parts[0].getNormalized()).setBuffer(parts[0].getBuffer()),
      );
    }
    const IndexArray = offset > 65535 ? Uint32Array : Uint16Array;
    merged.setIndices(doc.createAccessor().setType('SCALAR').setArray(new IndexArray(indices)).setBuffer(prims[0].getIndices().getBuffer()));
    prims.forEach((p) => {
      mesh.removePrimitive(p);
      p.dispose();
    });
    mesh.addPrimitive(merged);
  }
}

/** A character mesh without animations, minus the listed extra meshes (weapons). */
async function character(src, name, dropMeshes = []) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  root.listAnimations().forEach(dropAnimation);
  for (const node of root.listNodes()) {
    if (dropMeshes.includes(node.getName())) {
      node.getMesh()?.dispose();
      node.dispose();
    }
  }
  // One draw call per material instead of one per body part: the parts share a skin and
  // a transform, so their primitives can live in one mesh and then be joined.
  const parts = root.listNodes().filter((n) => n.getMesh() && n.getSkin());
  const [first, ...rest] = parts;
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
  let moved = 0;
  for (const n of rest) {
    if (n.getSkin() !== first.getSkin() || !same(n.getWorldMatrix(), first.getWorldMatrix())) continue;
    for (const prim of n.getMesh().listPrimitives()) first.getMesh().addPrimitive(prim);
    n.getMesh().dispose();
    n.dispose();
    moved++;
  }
  first.setName('Body');
  mergeByMaterial(doc, first.getMesh());
  console.log(`  ${name}: ${moved + 1}/${parts.length} parts -> ${first.getMesh().listPrimitives().length} draw call(s)`);
  await write(doc, name);
}

/** One file with every clip the game needs and only the bones. */
async function animations(src) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  for (const a of root.listAnimations()) {
    const short = CLIPS[a.getName()];
    if (short) a.setName(short);
    else dropAnimation(a);
  }
  for (const node of root.listNodes()) if (node.getMesh()) node.getMesh().dispose();
  root.listSkins().forEach((s) => s.dispose());
  await doc.transform(resample({ tolerance: 1e-4 }));
  await write(doc, 'anims.glb');
}

/** Small props merged into one file, each under a named root node. */
async function props(list) {
  const doc = await io.read(list[0][0]);
  const scene = doc.getRoot().listScenes()[0];
  scene.listChildren().forEach((n) => n.setName(list[0][1]));
  for (const [src, name] of list.slice(1)) {
    const other = await io.read(src);
    const map = mergeDocuments(doc, other);
    const otherScene = other.getRoot().listScenes()[0];
    for (const child of otherScene.listChildren()) {
      const n = map.get(child);
      n.setName(name);
      scene.addChild(n);
    }
  }
  for (const s of doc.getRoot().listScenes()) if (s !== scene) s.dispose();
  // a GLB holds one buffer: point every accessor at the first and drop the rest
  const [buffer, ...extra] = doc.getRoot().listBuffers();
  doc.getRoot().listAccessors().forEach((a) => a.setBuffer(buffer));
  extra.forEach((b) => b.dispose());
  doc.getRoot().setDefaultScene(scene);
  await write(doc, 'props.glb');
}

await animations(join(SKL, 'Characters/gltf/Skeleton_Minion.glb'));
await character(join(ADV, 'Characters/gltf/Rogue_Hooded.glb'), 'player.glb', [
  'Knife_Offhand',
  '1H_Crossbow',
  '2H_Crossbow',
  'Knife',
  'Throwable',
]);
await character(join(SKL, 'Characters/gltf/Skeleton_Minion.glb'), 'skel_minion.glb');
await character(join(SKL, 'Characters/gltf/Skeleton_Warrior.glb'), 'skel_warrior.glb');
await character(join(SKL, 'Characters/gltf/Skeleton_Rogue.glb'), 'skel_rogue.glb');
// Witch: the Mage with her hat and staff (no spellbooks or wand)
await character(join(ADV, 'Characters/gltf/Mage.glb'), 'mage.glb', ['Spellbook', 'Spellbook_open', '1H_Wand']);
// Rage Brute: the Barbarian with his two-handed axe only
await character(join(ADV, 'Characters/gltf/Barbarian.glb'), 'barbarian.glb', ['1H_Axe_Offhand', 'Barbarian_Round_Shield', '1H_Axe', 'Mug']);
// Mummy: the Rogue's body, wrapped in bandages by the game's shader
await character(join(ADV, 'Characters/gltf/Rogue.glb'), 'rogue.glb', ['Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Knife', 'Throwable', 'Rogue_Cape']);
await props([
  [join(ADV, 'Assets/gltf/sword_1handed.gltf'), 'sword'],
  [join(ADV, 'Assets/gltf/smokebomb.gltf'), 'bomb'],
  [join(SKL, 'Assets/gltf/Skeleton_Blade.gltf'), 'skelBlade'],
  [join(SKL, 'Assets/gltf/Skeleton_Axe.gltf'), 'skelAxe'],
  [join(SKL, 'Assets/gltf/Skeleton_Crossbow.gltf'), 'crossbow'],
]);
