import { fireGeometry, fireMaterial } from '../render/fire';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, FLAG_SIGIL, WALL_H, WALL_T, type Floor, type Maze, N, S, W, type WorldDef } from '@ld/shared';
import type { Preset } from '../render/presets';
import type { WorldTextures } from '../render/textures';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';
import { simpleMaterial, surfaceMaterial } from '../render/materials';

const CHUNK = 8;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color(0xffffff);
const TILE = 2.25; // meters per wall texture tile

interface Chunk {
  mesh: THREE.InstancedMesh;
  center: THREE.Vector3;
  radius: number;
}

export interface SconceInfo {
  /** World position of the flame (light source). */
  flame: THREE.Vector3;
  cell: number;
}

/** Wall on the vertical grid line x = vx between rows cy and cy+1 (boundary always solid). */
function vEdge(m: Maze, vx: number, cy: number): boolean {
  if (cy < 0 || cy >= m.h || vx < 0 || vx > m.w) return false;
  if (vx === 0 || vx === m.w) return true;
  return m.east[cy * m.w + vx - 1] === 1;
}

/** Wall on the horizontal grid line z = vy between columns cx and cx+1. */
function hEdge(m: Maze, cx: number, vy: number): boolean {
  if (cx < 0 || cx >= m.w || vy < 0 || vy > m.h) return false;
  if (vy === 0 || vy === m.h) return true;
  return m.south[(vy - 1) * m.w + cx] === 1;
}

/**
 * Renders one labyrinth floor: chunked instanced walls (§20.3.1), pillars at grid
 * vertices, floor, ceiling, glowing sigils and wall sconces.
 * Walls have a per-instance "rise" value animated in the vertex shader (§20.3.2),
 * ready for the Shift in Phase 2.
 */
export class MazeView {
  readonly group = new THREE.Group();
  readonly sconces: SconceInfo[] = [];
  private chunks: Chunk[] = [];
  private sigilMat: THREE.MeshBasicMaterial;
  private sigils!: THREE.InstancedMesh;
  private sigilCells: number[] = [];
  private sigilBase: THREE.Matrix4[] = [];
  private beamBase: THREE.Matrix4[] = [];
  private crackedKey = '';
  private beamMat: THREE.MeshBasicMaterial;
  private beams: THREE.InstancedMesh;
  /** Instance slot of every wall edge: (chunk << 16) | index. */
  private vSlot: Int32Array;
  private hSlot: Int32Array;
  private riseAttrs: THREE.InstancedBufferAttribute[] = [];
  private pillarRise: THREE.InstancedBufferAttribute;
  private crush: THREE.InstancedMesh;
  private crushRise: THREE.InstancedBufferAttribute;
  private moving: { slot: number; from: number; to: number; vx: number; vy: number; vertical: boolean }[] = [];
  private breaches: { slot: number; t: number; vx: number; vy: number; vertical: boolean }[] = [];
  private maze: Maze;
  private flameMesh: THREE.InstancedMesh;
  private flameBase: THREE.Matrix4[] = [];
  /** Sconces whose torch the player took (dark until the next Shift). */
  private sconceDark: Uint8Array = new Uint8Array(0);
  private glowGeo!: THREE.BufferGeometry;
  private glowBase!: Float32Array;
  private disposables: { dispose(): void }[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpS = new THREE.Matrix4();

  constructor(
    floor: Floor,
    preset: Preset,
    tex: WorldTextures,
    mask: LightMask,
    private world: WorldDef,
  ) {
    const m = floor.maze;
    this.maze = m;
    this.vSlot = new Int32Array((m.w + 1) * m.h).fill(-1);
    this.hSlot = new Int32Array((m.h + 1) * m.w).fill(-1);
    const wallMat = surfaceMaterial(preset, tex.wall, 0xffffff, { roughness: world.wet ? 0.6 : 0.8 });
    patchMazeMaterial(wallMat, mask, { rise: { height: WALL_H }, worldUvTile: TILE, ao: true });
    this.disposables.push(wallMat);

    // --- walls, grouped into chunks so far chunks are skipped ---
    const wallGeo = new THREE.BoxGeometry(CELL - WALL_T, WALL_H, WALL_T);
    wallGeo.translate(0, WALL_H / 2, 0);
    this.disposables.push(wallGeo);
    const cw = Math.ceil(m.w / CHUNK);
    const ch = Math.ceil(m.h / CHUNK);
    type Slot = { x: number; z: number; rotY: number; rise: number; v: boolean; key: number };
    const slots: Slot[][] = Array.from({ length: cw * ch }, () => []);
    const chunkOf = (cx: number, cy: number) =>
      Math.min(ch - 1, Math.floor(cy / CHUNK)) * cw + Math.min(cw - 1, Math.floor(cx / CHUNK));
    for (let cy = 0; cy < m.h; cy++)
      for (let vx = 0; vx <= m.w; vx++)
        slots[chunkOf(vx, cy)].push({
          x: vx * CELL,
          z: (cy + 0.5) * CELL,
          rotY: Math.PI / 2,
          rise: vEdge(m, vx, cy) ? 1 : 0,
          v: true,
          key: cy * (m.w + 1) + vx,
        });
    for (let vy = 0; vy <= m.h; vy++)
      for (let cx = 0; cx < m.w; cx++)
        slots[chunkOf(cx, vy)].push({
          x: (cx + 0.5) * CELL,
          z: vy * CELL,
          rotY: 0,
          rise: hEdge(m, cx, vy) ? 1 : 0,
          v: false,
          key: vy * m.w + cx,
        });

    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    for (const list of slots) {
      if (!list.length) continue;
      const chunkIndex = this.riseAttrs.length;
      const geo = wallGeo.clone();
      const rise = new Float32Array(list.length);
      const mesh = new THREE.InstancedMesh(geo, wallMat, list.length);
      const box = new THREE.Box3();
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, s.rotY);
        this.tmpM.compose(new THREE.Vector3(s.x, 0, s.z), q, one);
        mesh.setMatrixAt(i, this.tmpM);
        rise[i] = s.rise;
        (s.v ? this.vSlot : this.hSlot)[s.key] = (chunkIndex << 16) | i;
        box.expandByPoint(new THREE.Vector3(s.x, 0, s.z));
      });
      const riseAttr = new THREE.InstancedBufferAttribute(rise, 1);
      riseAttr.setUsage(THREE.DynamicDrawUsage);
      this.riseAttrs.push(riseAttr);
      geo.setAttribute('aRise', riseAttr);
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.disposables.push(geo);
      const center = box.getCenter(new THREE.Vector3());
      this.chunks.push({ mesh, center, radius: box.getSize(new THREE.Vector3()).length() / 2 + CELL });
    }

    // --- pillars at every grid vertex touched by a wall ---
    const pillarGeo = new THREE.BoxGeometry(WALL_T + 0.04, WALL_H, WALL_T + 0.04);
    pillarGeo.translate(0, WALL_H / 2, 0);
    const pillarCount = (m.w + 1) * (m.h + 1);
    const pillars = new THREE.InstancedMesh(pillarGeo, wallMat, pillarCount);
    const prise = new Float32Array(pillarCount);
    let pi = 0;
    for (let vy = 0; vy <= m.h; vy++) {
      for (let vx = 0; vx <= m.w; vx++) {
        this.tmpM.makeTranslation(vx * CELL, 0, vy * CELL);
        pillars.setMatrixAt(pi, this.tmpM);
        prise[pi++] =
          vEdge(m, vx, vy - 1) || vEdge(m, vx, vy) || hEdge(m, vx - 1, vy) || hEdge(m, vx, vy) ? 1 : 0;
      }
    }
    this.pillarRise = new THREE.InstancedBufferAttribute(prise, 1);
    this.pillarRise.setUsage(THREE.DynamicDrawUsage);
    pillarGeo.setAttribute('aRise', this.pillarRise);
    pillars.computeBoundingSphere();
    this.group.add(pillars);
    this.disposables.push(pillarGeo);

    // --- floor and ceiling (one draw call each) ---
    const sizeX = m.w * CELL;
    const sizeZ = m.h * CELL;
    for (const s of [tex.floor, tex.ceiling]) {
      s.map.repeat.set(m.w, m.h);
      s.normalMap?.repeat.set(m.w, m.h);
      s.emissiveMap?.repeat.set(m.w, m.h);
    }
    // damp stone floors catch the torchlight
    const floorMat = surfaceMaterial(preset, tex.floor, 0xffffff, { roughness: world.wet ? 0.35 : 0.55 });
    patchMazeMaterial(floorMat, mask, { ao: true });
    const floorGeo = new THREE.PlaneGeometry(sizeX, sizeZ);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(sizeX / 2, 0, sizeZ / 2);
    this.group.add(new THREE.Mesh(floorGeo, floorMat));

    const ceilMat = surfaceMaterial(preset, tex.ceiling, 0xbbbbbb);
    patchMazeMaterial(ceilMat, mask, { ao: true });
    const ceilGeo = new THREE.PlaneGeometry(sizeX, sizeZ);
    ceilGeo.rotateX(Math.PI / 2);
    ceilGeo.translate(sizeX / 2, WALL_H, sizeZ / 2);
    this.group.add(new THREE.Mesh(ceilGeo, ceilMat));
    this.disposables.push(floorMat, floorGeo, ceilMat, ceilGeo);

    // --- glowing crossroads sigils (safe zones) ---
    const sigilGeo = new THREE.PlaneGeometry(CELL * 0.85, CELL * 0.85);
    sigilGeo.rotateX(-Math.PI / 2);
    this.sigilMat = new THREE.MeshBasicMaterial({
      map: tex.sigil,
      color: world.sigil,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      // safe ground glows through the darkness: you can spot a sigil beyond your light
      fog: false,
    });
    const sigils = new THREE.InstancedMesh(sigilGeo, this.sigilMat, floor.sigils.length);
    this.sigils = sigils;
    this.sigilCells = floor.sigils.slice();
    floor.sigils.forEach((c, i) => {
      q.setFromAxisAngle(up, ((c * 2654435761) % 360) * (Math.PI / 180));
      this.tmpM.compose(new THREE.Vector3(((c % m.w) + 0.5) * CELL, 0.03, (Math.floor(c / m.w) + 0.5) * CELL), q, one);
      sigils.setMatrixAt(i, this.tmpM);
      this.sigilBase.push(this.tmpM.clone());
    });
    sigils.renderOrder = 1;
    this.group.add(sigils);
    this.disposables.push(sigilGeo, this.sigilMat);

    // columns of light over the sigils, shown while the bell warns of a Shift (§5.1)
    const beamGeo = new THREE.CylinderGeometry(1.05, 1.35, WALL_H, 16, 1, true).translate(0, WALL_H / 2, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: world.sigil,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.beams = new THREE.InstancedMesh(beamGeo, this.beamMat, floor.sigils.length);
    floor.sigils.forEach((c, i) => {
      this.tmpM.makeTranslation(((c % m.w) + 0.5) * CELL, 0, (Math.floor(c / m.w) + 0.5) * CELL);
      this.beams.setMatrixAt(i, this.tmpM);
      this.beamBase.push(this.tmpM.clone());
    });
    this.beams.visible = false;
    this.beams.renderOrder = 3;
    this.group.add(this.beams);
    this.disposables.push(beamGeo, this.beamMat);

    // crush pillars: slam up in every cell that is not a sigil during a Shift (§5.1)
    const crushCells: number[] = [];
    for (let i = 0; i < m.w * m.h; i++) if (!(m.flags[i] & FLAG_SIGIL)) crushCells.push(i);
    const crushGeo = new THREE.BoxGeometry(CELL * 0.62, WALL_H, CELL * 0.62).translate(0, WALL_H / 2, 0);
    this.crush = new THREE.InstancedMesh(crushGeo, wallMat, crushCells.length);
    const crise = new Float32Array(crushCells.length);
    crushCells.forEach((c, i) => {
      this.tmpM.makeTranslation(((c % m.w) + 0.5) * CELL, 0, (Math.floor(c / m.w) + 0.5) * CELL);
      this.crush.setMatrixAt(i, this.tmpM);
    });
    this.crushRise = new THREE.InstancedBufferAttribute(crise, 1);
    this.crushRise.setUsage(THREE.DynamicDrawUsage);
    crushGeo.setAttribute('aRise', this.crushRise);
    this.crush.visible = false;
    this.crush.computeBoundingSphere();
    this.group.add(this.crush);
    this.disposables.push(crushGeo);

    // --- wall sconces: bracket + torch, flame cones and one Points draw call for glows ---
    const bracket = new THREE.BoxGeometry(0.07, 0.07, 0.32).translate(0, 0, 0.16);
    const stick = new THREE.CylinderGeometry(0.03, 0.025, 0.42, 6).translate(0, 0.17, 0).rotateX(0.35).translate(0, 0, 0.3);
    const head = new THREE.CylinderGeometry(0.055, 0.045, 0.12, 6).translate(0, 0.39, 0).rotateX(0.35).translate(0, 0, 0.3);
    const sconceGeo = mergeGeometries([bracket, stick, head])!;
    const sconceMat = simpleMaterial(preset, 0x2e2a26);
    const flameGeo = fireGeometry(0.3, 0.52).translate(0, -0.06, 0);
    const flameMat = fireMaterial(world.flame, 0xffd27a);
    flameMat.uniforms.intensity.value = preset.post === 'off' ? 1.6 : 2.4;
    const sconceMesh = new THREE.InstancedMesh(sconceGeo, sconceMat, floor.sconces.length);
    this.flameMesh = new THREE.InstancedMesh(flameGeo, flameMat, floor.sconces.length);
    const glowPos = new Float32Array(floor.sconces.length * 3);
    const inward = [
      [0, 1],
      [-1, 0],
      [0, -1],
      [1, 0],
    ];
    floor.sconces.forEach((s, i) => {
      const [ix, iz] = inward[s.dir];
      const ex = s.dir === W ? s.x * CELL : s.dir === 1 ? (s.x + 1) * CELL : (s.x + 0.5) * CELL;
      const ez = s.dir === N ? s.y * CELL : s.dir === S ? (s.y + 1) * CELL : (s.y + 0.5) * CELL;
      const base = new THREE.Vector3(ex + ix * WALL_T * 0.5, 2.5, ez + iz * WALL_T * 0.5);
      q.setFromAxisAngle(up, Math.atan2(ix, iz));
      this.tmpM.compose(base, q, one);
      sconceMesh.setMatrixAt(i, this.tmpM);
      const flame = new THREE.Vector3(0, 0.44, 0.45).applyQuaternion(q).add(base);
      const fm = new THREE.Matrix4().makeTranslation(flame.x, flame.y, flame.z);
      this.flameBase.push(fm);
      this.flameMesh.setMatrixAt(i, fm);
      flame.toArray(glowPos, i * 3);
      this.sconces.push({ flame: flame.clone().add(new THREE.Vector3(ix * 0.15, 0.15, iz * 0.15)), cell: s.y * m.w + s.x });
    });
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    this.glowGeo = glowGeo;
    this.glowBase = glowPos.slice();
    this.sconceDark = new Uint8Array(floor.sconces.length);
    const glowMat = new THREE.PointsMaterial({
      map: tex.glow,
      size: 1.6,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const glow = new THREE.Points(glowGeo, glowMat);
    glow.renderOrder = 2;
    this.group.add(sconceMesh, this.flameMesh, glow);
    this.disposables.push(bracket, stick, head, sconceGeo, sconceMat, flameGeo, flameMat, glowGeo, glowMat);
  }

  update(time: number, camPos: THREE.Vector3, viewDistance: number, dt = 0): void {
    // skip chunks entirely beyond the fog
    for (const c of this.chunks) c.mesh.visible = camPos.distanceTo(c.center) - c.radius < viewDistance;
    // flame flicker
    for (let i = 0; i < this.flameBase.length; i++) {
      if (this.sconceDark[i]) {
        this.flameMesh.setMatrixAt(i, ZERO);
        continue;
      }
      const f = 0.92 + Math.sin(time * 13 + i * 7.1) * 0.05 + Math.sin(time * 23.7 + i * 3.3) * 0.04;
      this.tmpS.makeScale(1, f, 1);
      this.tmpM.multiplyMatrices(this.flameBase[i], this.tmpS);
      this.flameMesh.setMatrixAt(i, this.tmpM);
    }
    this.flameMesh.instanceMatrix.needsUpdate = true;
    // grenade breaches sink quickly
    if (this.breaches.length) {
      for (const b of this.breaches) {
        b.t = Math.min(1, b.t + dt / 0.35);
        this.setSlotRise(b.slot, 1 - b.t);
      }
      this.refreshPillars(this.breaches);
      this.breaches = this.breaches.filter((b) => b.t < 1);
    }
  }

  isSconceLit(i: number): boolean {
    return !this.sconceDark[i];
  }

  /** The player takes the torch from a sconce (dark = true), or every sconce is lit again (a Shift). */
  setSconceDark(i: number, dark: boolean): void {
    this.sconceDark[i] = dark ? 1 : 0;
    const pos = this.glowGeo.getAttribute('position') as THREE.BufferAttribute;
    pos.setY(i, dark ? -50 : this.glowBase[i * 3 + 1]);
    pos.needsUpdate = true;
  }

  relightSconces(): void {
    for (let i = 0; i < this.sconceDark.length; i++) if (this.sconceDark[i]) this.setSconceDark(i, false);
  }

  /**
   * Cracked sigils (Floor 3+, §5.2): flicker during the warning, then go dark (hidden) at T − 10 s.
   * An empty set restores every sigil.
   */
  setCracked(cells: Set<number>, dark: boolean, time: number): void {
    const off = Math.sin(time * 25) > 0.2;
    const key = `${[...cells].join(',')}|${dark}|${off}`;
    if (key === this.crackedKey) return;
    this.crackedKey = key;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    this.sigilCells.forEach((c, i) => {
      const hide = cells.has(c) && (dark || off);
      this.sigils.setMatrixAt(i, hide ? hidden : this.sigilBase[i]);
      this.beams.setMatrixAt(i, hide ? hidden : this.beamBase[i]);
    });
    this.sigils.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
  }

  /**
   * Sigil glow: 0 = calm, 1 = the bell has rung (bright, columns of light), 2 = last 10 s (fast pulse).
   */
  setAlert(level: number, time: number): void {
    if (level <= 0) {
      this.sigilMat.opacity = 0.32 + Math.sin(time * 1.6) * 0.08;
      this.sigilMat.color.setHex(this.world.sigil);
      this.beams.visible = false;
      return;
    }
    const speed = level >= 2 ? 9 : 3.2;
    const pulse = 0.5 + 0.5 * Math.sin(time * speed);
    this.sigilMat.opacity = 0.75 + pulse * 0.25;
    this.sigilMat.color.setHex(this.world.sigil).lerp(WHITE, level >= 2 ? 0.4 : 0.2);
    this.beams.visible = true;
    this.beamMat.opacity = 0.1 + pulse * (level >= 2 ? 0.16 : 0.09);
  }

  private setSlotRise(slot: number, v: number): void {
    const attr = this.riseAttrs[slot >> 16];
    (attr.array as Float32Array)[slot & 0xffff] = v;
    attr.needsUpdate = true;
  }

  private slotRise(slot: number): number {
    return (this.riseAttrs[slot >> 16].array as Float32Array)[slot & 0xffff];
  }

  /** Start a Shift: remember which walls sink and which rise. */
  beginShift(from: Maze, to: Maze): void {
    this.moving = [];
    for (let cy = 0; cy < from.h; cy++)
      for (let vx = 1; vx < from.w; vx++) {
        const a = vEdge(from, vx, cy) ? 1 : 0;
        const b = vEdge(to, vx, cy) ? 1 : 0;
        if (a !== b) this.moving.push({ slot: this.vSlot[cy * (from.w + 1) + vx], from: a, to: b, vx, vy: cy, vertical: true });
      }
    for (let vy = 1; vy < from.h; vy++)
      for (let cx = 0; cx < from.w; cx++) {
        const a = hEdge(from, cx, vy) ? 1 : 0;
        const b = hEdge(to, cx, vy) ? 1 : 0;
        if (a !== b) this.moving.push({ slot: this.hSlot[vy * from.w + cx], from: a, to: b, vx: cx, vy, vertical: false });
      }
    this.crush.visible = true;
  }

  /** Drive the Shift animation; t = seconds since it began (§5.1 timeline). */
  setShiftTime(t: number, sinkEnd: number, crushAt: number, riseEnd: number): void {
    const ease = (k: number) => {
      const c = Math.max(0, Math.min(1, k));
      return c * c * (3 - 2 * c);
    };
    const sink = ease(t / sinkEnd);
    const rise = ease((t - sinkEnd) / (riseEnd - sinkEnd));
    // walls shudder a little while they move
    const shudder = t < riseEnd ? Math.sin(t * 40) * 0.015 : 0;
    for (const mv of this.moving) this.setSlotRise(mv.slot, mv.from ? Math.max(0, 1 - sink + shudder) : Math.min(1, rise + shudder));
    this.refreshPillars(this.moving);
    // crush pillars: slam up fast, hold, retract by riseEnd - 0.5
    let c = 0;
    if (t >= crushAt) c = Math.min(1, (t - crushAt) / 0.12);
    const retract = riseEnd - 0.5;
    if (t > crushAt + 0.9) c = Math.max(0, 1 - (t - crushAt - 0.9) / Math.max(0.1, retract - crushAt - 0.9));
    const arr = this.crushRise.array as Float32Array;
    arr.fill(c);
    this.crushRise.needsUpdate = true;
    this.crush.visible = c > 0.001;
  }

  /** The Shift is over: the new layout is final. */
  endShift(to: Maze): void {
    for (const mv of this.moving) this.setSlotRise(mv.slot, mv.to);
    this.refreshPillars(this.moving);
    this.moving = [];
    this.crush.visible = false;
    this.maze = to;
  }

  /** A grenade blew this wall away (until the next Shift). */
  breach(m: Maze, x: number, y: number, dir: number): void {
    this.maze = m;
    const vertical = dir === 1 || dir === W;
    const vx = dir === W ? x : x + 1;
    const vy = dir === N ? y : y + 1;
    const slot = vertical ? this.vSlot[y * (m.w + 1) + vx] : this.hSlot[vy * m.w + x];
    if (slot >= 0) this.breaches.push({ slot, t: 0, vx: vertical ? vx : x, vy: vertical ? y : vy, vertical });
  }

  /** A pillar stands as high as the highest wall that touches it. */
  private refreshPillars(edges: { vx: number; vy: number; vertical: boolean }[]): void {
    const m = this.maze;
    const W1 = m.w + 1;
    const arr = this.pillarRise.array as Float32Array;
    const rise = (v: boolean, a: number, b: number) => {
      if (v) {
        if (b < 0 || b >= m.h || a < 0 || a > m.w) return 0;
        return this.slotRise(this.vSlot[b * W1 + a]);
      }
      if (a < 0 || a >= m.w || b < 0 || b > m.h) return 0;
      return this.slotRise(this.hSlot[b * m.w + a]);
    };
    const touch = (px: number, py: number) => {
      if (px < 0 || py < 0 || px > m.w || py > m.h) return;
      arr[py * W1 + px] = Math.max(rise(true, px, py - 1), rise(true, px, py), rise(false, px - 1, py), rise(false, px, py));
    };
    for (const e of edges) {
      if (e.vertical) {
        touch(e.vx, e.vy);
        touch(e.vx, e.vy + 1);
      } else {
        touch(e.vx, e.vy);
        touch(e.vx + 1, e.vy);
      }
    }
    this.pillarRise.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}
