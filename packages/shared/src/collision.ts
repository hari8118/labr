import { CELL, WALL_T } from './constants';
import type { Maze } from './maze/grid';

const HT = WALL_T / 2;

/**
 * Collect wall boxes [minX, minZ, maxX, maxZ] for cells in [x0..x1] × [y0..y1].
 * Each cell contributes its east/south wall, plus the outer west/north boundary.
 * Walls are extended by half their thickness at both ends so corners are closed.
 */
export function collectWalls(m: Maze, x0: number, y0: number, x1: number, y1: number, out: number[]): number[] {
  out.length = 0;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(m.w - 1, x1);
  y1 = Math.min(m.h - 1, y1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * m.w + x;
      if (m.east[i] || x === m.w - 1) {
        const wx = (x + 1) * CELL;
        out.push(wx - HT, y * CELL - HT, wx + HT, (y + 1) * CELL + HT);
      }
      if (m.south[i] || y === m.h - 1) {
        const wz = (y + 1) * CELL;
        out.push(x * CELL - HT, wz - HT, (x + 1) * CELL + HT, wz + HT);
      }
      if (x === 0) out.push(-HT, y * CELL - HT, HT, (y + 1) * CELL + HT);
      if (y === 0) out.push(x * CELL - HT, -HT, (x + 1) * CELL + HT, HT);
    }
  }
  return out;
}

const scratch: number[] = [];

/** Push a circle out of nearby walls. Mutates pos. Returns true if it touched a wall. */
export function resolveCircle(m: Maze, pos: { x: number; z: number }, r: number): boolean {
  const cx = Math.floor(pos.x / CELL);
  const cy = Math.floor(pos.z / CELL);
  const walls = collectWalls(m, cx - 1, cy - 1, cx + 1, cy + 1, scratch);
  let hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (let k = 0; k < walls.length; k += 4) {
      const minX = walls[k];
      const minZ = walls[k + 1];
      const maxX = walls[k + 2];
      const maxZ = walls[k + 3];
      const qx = Math.min(Math.max(pos.x, minX), maxX);
      const qz = Math.min(Math.max(pos.z, minZ), maxZ);
      const dx = pos.x - qx;
      const dz = pos.z - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = moved = true;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (r - d);
        pos.z += (dz / d) * (r - d);
      } else {
        // Centre inside the box: push out along the axis of least penetration.
        const pl = pos.x - minX + r;
        const pr = maxX - pos.x + r;
        const pt = pos.z - minZ + r;
        const pb = maxZ - pos.z + r;
        const min = Math.min(pl, pr, pt, pb);
        if (min === pl) pos.x -= pl;
        else if (min === pr) pos.x += pr;
        else if (min === pt) pos.z -= pt;
        else pos.z += pb;
      }
    }
    if (!moved) break;
  }
  return hit;
}

/**
 * 2D ray against walls (height ignored). Returns the distance to the first hit,
 * or maxT if nothing is hit. Direction must be normalised.
 */
export function raycastWalls(m: Maze, ox: number, oz: number, dx: number, dz: number, maxT: number): number {
  const ex = ox + dx * maxT;
  const ez = oz + dz * maxT;
  const walls = collectWalls(
    m,
    Math.floor(Math.min(ox, ex) / CELL) - 1,
    Math.floor(Math.min(oz, ez) / CELL) - 1,
    Math.floor(Math.max(ox, ex) / CELL) + 1,
    Math.floor(Math.max(oz, ez) / CELL) + 1,
    scratch,
  );
  let best = maxT;
  const inv = (v: number) => (Math.abs(v) < 1e-9 ? 1e9 : 1 / v);
  const ix = inv(dx);
  const iz = inv(dz);
  for (let k = 0; k < walls.length; k += 4) {
    let t1 = (walls[k] - ox) * ix;
    let t2 = (walls[k + 2] - ox) * ix;
    let tmin = Math.min(t1, t2);
    let tmax = Math.max(t1, t2);
    t1 = (walls[k + 1] - oz) * iz;
    t2 = (walls[k + 3] - oz) * iz;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(tmin, 0) && tmin < best) best = Math.max(0, tmin);
  }
  return best;
}
