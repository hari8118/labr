/**
 * Maze grid. Each cell stores only its EAST and SOUTH wall, so every interior wall
 * exists exactly once and can never disagree with its neighbour. The outer boundary
 * (north of row 0, west of column 0, and the far east/south edges) is always solid.
 */
export const N = 0;
export const E = 1;
export const S = 2;
export const W = 3;
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly Dir[] = [N, E, S, W];
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const OPPOSITE = [S, W, N, E] as const;

export const FLAG_SIGIL = 1;
export const FLAG_SCONCE = 2;
/** Cell belongs to the Rune Altar chamber (never shifts). */
export const FLAG_ROOM = 4;
/** The altar itself (center of the chamber). */
export const FLAG_ALTAR = 8;
/** Rune Vault: a locked dead end that holds a Rune Stone. */
export const FLAG_VAULT = 16;

export interface Maze {
  w: number;
  h: number;
  /** 1 = wall on the east side of the cell. */
  east: Uint8Array;
  /** 1 = wall on the south side of the cell. */
  south: Uint8Array;
  flags: Uint8Array;
}

export function createMaze(w: number, h: number): Maze {
  return {
    w,
    h,
    east: new Uint8Array(w * h).fill(1),
    south: new Uint8Array(w * h).fill(1),
    flags: new Uint8Array(w * h),
  };
}

export function cloneMaze(m: Maze): Maze {
  return { w: m.w, h: m.h, east: m.east.slice(), south: m.south.slice(), flags: m.flags.slice() };
}

export function inBounds(m: Maze, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < m.w && y < m.h;
}

export function hasWall(m: Maze, x: number, y: number, d: Dir): boolean {
  switch (d) {
    case N:
      return y === 0 || m.south[(y - 1) * m.w + x] === 1;
    case S:
      return y === m.h - 1 || m.south[y * m.w + x] === 1;
    case W:
      return x === 0 || m.east[y * m.w + x - 1] === 1;
    default:
      return x === m.w - 1 || m.east[y * m.w + x] === 1;
  }
}

/** Set or clear an interior wall. Boundary walls are ignored (always solid). */
export function setWall(m: Maze, x: number, y: number, d: Dir, wall: boolean): void {
  const v = wall ? 1 : 0;
  switch (d) {
    case N:
      if (y > 0) m.south[(y - 1) * m.w + x] = v;
      break;
    case S:
      if (y < m.h - 1) m.south[y * m.w + x] = v;
      break;
    case W:
      if (x > 0) m.east[y * m.w + x - 1] = v;
      break;
    default:
      if (x < m.w - 1) m.east[y * m.w + x] = v;
  }
}

export function openings(m: Maze, x: number, y: number): number {
  let n = 0;
  for (const d of DIRS) if (!hasWall(m, x, y, d)) n++;
  return n;
}

/**
 * Breadth-first distances (in steps) from the given source cells through open edges.
 * Unreachable cells are -1. Stops expanding past maxDist when given.
 */
export function bfs(m: Maze, sources: Iterable<number>, maxDist = Infinity, out?: Int32Array): Int32Array {
  const dist = out ?? new Int32Array(m.w * m.h);
  dist.fill(-1);
  const queue = new Int32Array(m.w * m.h);
  let head = 0;
  let tail = 0;
  for (const s of sources) {
    if (dist[s] === -1) {
      dist[s] = 0;
      queue[tail++] = s;
    }
  }
  while (head < tail) {
    const c = queue[head++];
    const d = dist[c];
    if (d >= maxDist) continue;
    const x = c % m.w;
    const y = (c / m.w) | 0;
    for (const dir of DIRS) {
      if (hasWall(m, x, y, dir)) continue;
      const n = (y + DY[dir]) * m.w + (x + DX[dir]);
      if (dist[n] !== -1) continue;
      dist[n] = d + 1;
      queue[tail++] = n;
    }
  }
  return dist;
}

/**
 * Walls that a Shift must keep exactly as they are (sigils, prefab rooms, sconce walls).
 * Same layout as Maze.east / Maze.south: 1 = locked.
 */
export interface Locks {
  east: Uint8Array;
  south: Uint8Array;
}

export function createLocks(m: Maze): Locks {
  return { east: new Uint8Array(m.w * m.h), south: new Uint8Array(m.w * m.h) };
}

/** True for boundary walls and for locked interior walls. */
export function isLocked(m: Maze, locks: Locks, x: number, y: number, d: Dir): boolean {
  switch (d) {
    case N:
      return y === 0 || locks.south[(y - 1) * m.w + x] === 1;
    case S:
      return y === m.h - 1 || locks.south[y * m.w + x] === 1;
    case W:
      return x === 0 || locks.east[y * m.w + x - 1] === 1;
    default:
      return x === m.w - 1 || locks.east[y * m.w + x] === 1;
  }
}

export function lockWall(m: Maze, locks: Locks, x: number, y: number, d: Dir): void {
  switch (d) {
    case N:
      if (y > 0) locks.south[(y - 1) * m.w + x] = 1;
      break;
    case S:
      if (y < m.h - 1) locks.south[y * m.w + x] = 1;
      break;
    case W:
      if (x > 0) locks.east[y * m.w + x - 1] = 1;
      break;
    default:
      if (x < m.w - 1) locks.east[y * m.w + x] = 1;
  }
}

export function lockCell(m: Maze, locks: Locks, cell: number): void {
  const x = cell % m.w;
  const y = (cell / m.w) | 0;
  for (const d of DIRS) lockWall(m, locks, x, y, d);
}

/** Walls of either maze (used for collision and light while a Shift is moving walls). */
export function unionMaze(a: Maze, b: Maze): Maze {
  const east = new Uint8Array(a.east.length);
  const south = new Uint8Array(a.south.length);
  for (let i = 0; i < east.length; i++) {
    east[i] = a.east[i] | b.east[i];
    south[i] = a.south[i] | b.south[i];
  }
  return { w: a.w, h: a.h, east, south, flags: a.flags };
}

export function cellOf(m: Maze, x: number, y: number): number {
  return y * m.w + x;
}
