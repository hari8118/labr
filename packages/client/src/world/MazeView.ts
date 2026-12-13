import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, WALL_H, WALL_T, type Floor, type Maze, N, S, W } from '@ld/shared';
import type { Preset } from '../render/presets';
import type { WorldTextures } from '../render/textures';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';
import { simpleMaterial, surfaceMaterial } from '../render/materials';

const CHUNK = 8;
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
  private flameMesh: THREE.InstancedMesh;
  private flameBase: THREE.Matrix4[] = [];
  private disposables: { dispose(): void }[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpS = new THREE.Matrix4();

  constructor(
    floor: Floor,
    preset: Preset,
    tex: WorldTextures,
    mask: LightMask,
  ) {
    const m = floor.maze;
    const wallMat = surfaceMaterial(preset, tex.wall);
    patchMazeMaterial(wallMat, mask, { rise: { height: WALL_H }, worldUvTile: TILE });
    this.disposables.push(wallMat);

    // --- walls, grouped into chunks so far chunks are skipped ---
    const wallGeo = new THREE.BoxGeometry(CELL - WALL_T, WALL_H, WALL_T);
    wallGeo.translate(0, WALL_H / 2, 0);
    this.disposables.push(wallGeo);
    const cw = Math.ceil(m.w / CHUNK);
    const ch = Math.ceil(m.h / CHUNK);
    type Slot = { x: number; z: number; rotY: number; rise: number };
    const slots: Slot[][] = Array.from({ length: cw * ch }, () => []);
    const chunkOf = (cx: number, cy: number) =>
      Math.min(ch - 1, Math.floor(cy / CHUNK)) * cw + Math.min(cw - 1, Math.floor(cx / CHUNK));
    for (let cy = 0; cy < m.h; cy++)
      for (let vx = 0; vx <= m.w; vx++)
        slots[chunkOf(vx, cy)].push({ x: vx * CELL, z: (cy + 0.5) * CELL, rotY: Math.PI / 2, rise: vEdge(m, vx, cy) ? 1 : 0 });
    for (let vy = 0; vy <= m.h; vy++)
      for (let cx = 0; cx < m.w; cx++)
        slots[chunkOf(cx, vy)].push({ x: (cx + 0.5) * CELL, z: vy * CELL, rotY: 0, rise: hEdge(m, cx, vy) ? 1 : 0 });

    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    for (const list of slots) {
      if (!list.length) continue;
      const geo = wallGeo.clone();
      const rise = new Float32Array(list.length);
      const mesh = new THREE.InstancedMesh(geo, wallMat, list.length);
      const box = new THREE.Box3();
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, s.rotY);
        this.tmpM.compose(new THREE.Vector3(s.x, 0, s.z), q, one);
        mesh.setMatrixAt(i, this.tmpM);
        rise[i] = s.rise;
        box.expandByPoint(new THREE.Vector3(s.x, 0, s.z));
      });
      geo.setAttribute('aRise', new THREE.InstancedBufferAttribute(rise, 1));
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
    pillarGeo.setAttribute('aRise', new THREE.InstancedBufferAttribute(prise, 1));
    pillars.computeBoundingSphere();
    this.group.add(pillars);
    this.disposables.push(pillarGeo);

    // --- floor and ceiling (one draw call each) ---
    const sizeX = m.w * CELL;
    const sizeZ = m.h * CELL;
    for (const s of [tex.floor, tex.ceiling]) {
      s.map.repeat.set(m.w, m.h);
      s.normalMap?.repeat.set(m.w, m.h);
    }
    const floorMat = surfaceMaterial(preset, tex.floor);
    patchMazeMaterial(floorMat, mask);
    const floorGeo = new THREE.PlaneGeometry(sizeX, sizeZ);
    floorGeo.rotateX(-Math.PI / 2);
    floorGeo.translate(sizeX / 2, 0, sizeZ / 2);
    this.group.add(new THREE.Mesh(floorGeo, floorMat));

    const ceilMat = surfaceMaterial(preset, tex.ceiling, 0xbbbbbb);
    patchMazeMaterial(ceilMat, mask);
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
      color: 0x3f6dff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sigils = new THREE.InstancedMesh(sigilGeo, this.sigilMat, floor.sigils.length);
    floor.sigils.forEach((c, i) => {
      q.setFromAxisAngle(up, ((c * 2654435761) % 360) * (Math.PI / 180));
      this.tmpM.compose(new THREE.Vector3(((c % m.w) + 0.5) * CELL, 0.03, (Math.floor(c / m.w) + 0.5) * CELL), q, one);
      sigils.setMatrixAt(i, this.tmpM);
    });
    sigils.renderOrder = 1;
    this.group.add(sigils);
    this.disposables.push(sigilGeo, this.sigilMat);

    // --- wall sconces: bracket + torch, flame cones and one Points draw call for glows ---
    const bracket = new THREE.BoxGeometry(0.07, 0.07, 0.32).translate(0, 0, 0.16);
    const stick = new THREE.CylinderGeometry(0.03, 0.025, 0.42, 6).translate(0, 0.17, 0).rotateX(0.35).translate(0, 0, 0.3);
    const head = new THREE.CylinderGeometry(0.055, 0.045, 0.12, 6).translate(0, 0.39, 0).rotateX(0.35).translate(0, 0, 0.3);
    const sconceGeo = mergeGeometries([bracket, stick, head])!;
    const sconceMat = simpleMaterial(preset, 0x3b2a1c);
    const flameGeo = new THREE.ConeGeometry(0.09, 0.34, 6).translate(0, 0.17, 0);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, fog: false });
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

  update(time: number, camPos: THREE.Vector3, viewDistance: number): void {
    // skip chunks entirely beyond the fog
    for (const c of this.chunks) c.mesh.visible = camPos.distanceTo(c.center) - c.radius < viewDistance;
    // gentle sigil pulse
    this.sigilMat.opacity = 0.45 + Math.sin(time * 1.6) * 0.1;
    // flame flicker
    for (let i = 0; i < this.flameBase.length; i++) {
      const f = 0.85 + Math.sin(time * 13 + i * 7.1) * 0.1 + Math.sin(time * 23.7 + i * 3.3) * 0.07;
      this.tmpS.makeScale(1, f, 1);
      this.tmpM.multiplyMatrices(this.flameBase[i], this.tmpS);
      this.flameMesh.setMatrixAt(i, this.tmpM);
    }
    this.flameMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}
