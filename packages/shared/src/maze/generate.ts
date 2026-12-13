import { Rng } from '../rng';
import {
  bfs,
  createMaze,
  DIRS,
  DX,
  DY,
  FLAG_SCONCE,
  FLAG_SIGIL,
  hasWall,
  inBounds,
  type Dir,
  type Maze,
  openings,
  setWall,
} from './grid';

export interface GenOptions {
  w: number;
  h: number;
  seed: number;
  /** Fraction of dead ends to open into loops (0..1). */
  braid: number;
  /** Every cell must be within this many steps of a sigil. */
  maxSigilDist: number;
  /** Wall sconces per 100 cells. */
  sconceDensity?: number;
}

export interface Sconce {
  x: number;
  y: number;
  /** The wall of cell (x, y) the sconce hangs on. */
  dir: Dir;
}

export interface Floor {
  seed: number;
  maze: Maze;
  sigils: number[];
  sconces: Sconce[];
  spawn: { x: number; y: number };
}

/** Walled neighbours of a cell that are inside the grid (candidates for opening). */
function walledNeighbours(m: Maze, x: number, y: number): Dir[] {
  const out: Dir[] = [];
  for (const d of DIRS) {
    if (hasWall(m, x, y, d) && inBounds(m, x + DX[d], y + DY[d])) out.push(d);
  }
  return out;
}

/** Step 3 of §4.2: recursive backtracker (iterative) for long, winding corridors. */
function carve(m: Maze, rng: Rng): void {
  const visited = new Uint8Array(m.w * m.h);
  const stack: number[] = [];
  const start = rng.int(m.w * m.h);
  visited[start] = 1;
  stack.push(start);
  const options: Dir[] = [];
  while (stack.length) {
    const c = stack[stack.length - 1];
    const x = c % m.w;
    const y = (c / m.w) | 0;
    options.length = 0;
    for (const d of DIRS) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (inBounds(m, nx, ny) && !visited[ny * m.w + nx]) options.push(d);
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const d = rng.pick(options);
    setWall(m, x, y, d, false);
    const n = (y + DY[d]) * m.w + (x + DX[d]);
    visited[n] = 1;
    stack.push(n);
  }
}

/** Step 4: open a fraction of dead ends, preferring to join two dead ends together. */
function braid(m: Maze, rng: Rng, fraction: number): void {
  const deadEnds: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) if (openings(m, i % m.w, (i / m.w) | 0) === 1) deadEnds.push(i);
  rng.shuffle(deadEnds);
  const count = Math.round(deadEnds.length * fraction);
  for (let k = 0; k < count; k++) {
    const c = deadEnds[k];
    const x = c % m.w;
    const y = (c / m.w) | 0;
    if (openings(m, x, y) !== 1) continue; // already fixed by an earlier opening
    const cands = walledNeighbours(m, x, y);
    if (!cands.length) continue;
    const toDeadEnd = cands.filter((d) => openings(m, x + DX[d], y + DY[d]) === 1);
    setWall(m, x, y, rng.pick(toDeadEnd.length ? toDeadEnd : cands), false);
  }
}

function markSigils(m: Maze): number[] {
  const sigils: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) {
    if (openings(m, i % m.w, (i / m.w) | 0) >= 3) {
      m.flags[i] |= FLAG_SIGIL;
      sigils.push(i);
    } else {
      m.flags[i] &= ~FLAG_SIGIL;
    }
  }
  return sigils;
}

/**
 * Step 6: make sure no cell is more than maxDist steps from a sigil by turning the
 * farthest corridor cells into junctions.
 */
function guaranteeSafeZones(m: Maze, rng: Rng, maxDist: number): void {
  const canBecomeJunction = (i: number) => {
    const x = i % m.w;
    const y = (i / m.w) | 0;
    const o = openings(m, x, y);
    return o < 3 && o + walledNeighbours(m, x, y).length >= 3;
  };
  for (let guard = 0; guard < m.w * m.h; guard++) {
    const sigils = markSigils(m);
    const dist = bfs(m, sigils.length ? sigils : [0]);
    let worst = -1;
    let worstDist = sigils.length ? maxDist : -1;
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] > worstDist) {
        worstDist = dist[i];
        worst = i;
      }
    }
    if (worst === -1) return;
    // Turn the nearest cell that can become a junction (corners can't) into one.
    const near = bfs(m, [worst]);
    let target = -1;
    for (let i = 0; i < near.length; i++) {
      if (near[i] >= 0 && canBecomeJunction(i) && (target === -1 || near[i] < near[target])) target = i;
    }
    if (target === -1) return;
    const x = target % m.w;
    const y = (target / m.w) | 0;
    while (openings(m, x, y) < 3) setWall(m, x, y, rng.pick(walledNeighbours(m, x, y)), false);
  }
}

function placeSconces(m: Maze, rng: Rng, density: number): Sconce[] {
  const cells: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) {
    if (!(m.flags[i] & FLAG_SIGIL) && openings(m, i % m.w, (i / m.w) | 0) <= 2) cells.push(i);
  }
  rng.shuffle(cells);
  const want = Math.max(1, Math.round((m.w * m.h * density) / 100));
  const out: Sconce[] = [];
  for (const c of cells) {
    if (out.length >= want) break;
    const x = c % m.w;
    const y = (c / m.w) | 0;
    // keep sconces apart so they work as landmarks
    if (out.some((s) => Math.abs(s.x - x) + Math.abs(s.y - y) < 4)) continue;
    const walls = DIRS.filter((d) => hasWall(m, x, y, d));
    if (!walls.length) continue;
    m.flags[c] |= FLAG_SCONCE;
    out.push({ x, y, dir: rng.pick(walls) });
  }
  return out;
}

export function isConnected(m: Maze): boolean {
  const dist = bfs(m, [0]);
  for (let i = 0; i < dist.length; i++) if (dist[i] < 0) return false;
  return true;
}

export function generateFloor(opts: GenOptions): Floor {
  const rng = new Rng(opts.seed);
  const m = createMaze(opts.w, opts.h);
  carve(m, rng);
  braid(m, rng, opts.braid);
  guaranteeSafeZones(m, rng, opts.maxSigilDist);
  const sigils = markSigils(m);
  const sconces = placeSconces(m, new Rng(opts.seed ^ 0x5c0ce), opts.sconceDensity ?? 3);

  // Start on the sigil closest to a corner, so the player has the whole maze ahead.
  let spawnIdx = sigils[0] ?? 0;
  let best = Infinity;
  for (const s of sigils) {
    const d = (s % m.w) + ((s / m.w) | 0);
    if (d < best) {
      best = d;
      spawnIdx = s;
    }
  }
  return {
    seed: opts.seed,
    maze: m,
    sigils,
    sconces,
    spawn: { x: spawnIdx % m.w, y: (spawnIdx / m.w) | 0 },
  };
}

/** Floor 1 settings from GAME_DESIGN.md §4.4. */
export const FLOOR_PRESETS = {
  floor1: { w: 17, h: 17, braid: 0.2, maxSigilDist: 6 },
  stress: { w: 29, h: 29, braid: 0.1, maxSigilDist: 9 },
} as const;
