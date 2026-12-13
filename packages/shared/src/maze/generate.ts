import { Rng } from '../rng';
import {
  bfs,
  createLocks,
  createMaze,
  DIRS,
  DX,
  DY,
  E,
  FLAG_ALTAR,
  FLAG_ROOM,
  FLAG_SCONCE,
  FLAG_SIGIL,
  FLAG_VAULT,
  hasWall,
  inBounds,
  isLocked,
  lockCell,
  lockWall,
  type Dir,
  type Locks,
  type Maze,
  N,
  openings,
  S,
  setWall,
  W,
} from './grid';

export interface GenOptions {
  w: number;
  h: number;
  seed: number;
  /** Fraction of dead ends to open into loops (0..1). */
  braid: number;
  /** Every cell must be within this many steps of a sigil, in every layout. */
  maxSigilDist: number;
  /** Wall sconces per 100 cells. */
  sconceDensity?: number;
  /** Rune Vaults to place (default 3). */
  vaults?: number;
  /** Roughly one sigil per this many cells (default 65). */
  cellsPerSigil?: number;
}

export interface Sconce {
  x: number;
  y: number;
  /** The wall of cell (x, y) the sconce hangs on. */
  dir: Dir;
}

export interface Cell {
  x: number;
  y: number;
}

export interface Floor {
  seed: number;
  /** The current layout. Replaced by every Shift; flags and locked walls never change. */
  maze: Maze;
  locks: Locks;
  braid: number;
  maxSigilDist: number;
  /** Safe sigil cells (fixed for the whole floor). Includes the altar. */
  sigils: number[];
  sconces: Sconce[];
  spawn: Cell;
  altar: Cell;
  /** Rune Vault dead ends, one Rune Stone each. */
  vaults: Cell[];
}

const cx = (m: Maze, c: number) => c % m.w;
const cy = (m: Maze, c: number) => (c / m.w) | 0;

/** Walled neighbours inside the grid whose wall may be changed. */
function openable(m: Maze, locks: Locks, x: number, y: number): Dir[] {
  const out: Dir[] = [];
  for (const d of DIRS) {
    if (hasWall(m, x, y, d) && !isLocked(m, locks, x, y, d) && inBounds(m, x + DX[d], y + DY[d])) out.push(d);
  }
  return out;
}

/**
 * Step 3 of §4.2: recursive backtracker (long, winding corridors) that respects locked walls.
 * Unlocked walls must all be closed on entry. Cells already joined by locked open walls
 * (prefab rooms) are entered as one piece, so no loops are created through them.
 */
export function carve(m: Maze, rng: Rng, locks: Locks): void {
  const n = m.w * m.h;
  const visited = new Uint8Array(n);
  const stack: number[] = [];
  const flood: number[] = [];
  const visit = (start: number) => {
    visited[start] = 1;
    flood.push(start);
    while (flood.length) {
      const c = flood.pop()!;
      stack.push(c);
      const x = cx(m, c);
      const y = cy(m, c);
      for (const d of DIRS) {
        if (hasWall(m, x, y, d)) continue;
        const nb = (y + DY[d]) * m.w + x + DX[d];
        if (!visited[nb]) {
          visited[nb] = 1;
          flood.push(nb);
        }
      }
    }
  };
  visit(rng.int(n));
  const options: Dir[] = [];
  while (stack.length) {
    const c = stack[stack.length - 1];
    const x = cx(m, c);
    const y = cy(m, c);
    options.length = 0;
    for (const d of DIRS) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (inBounds(m, nx, ny) && !visited[ny * m.w + nx] && !isLocked(m, locks, x, y, d)) options.push(d);
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const d = rng.pick(options);
    setWall(m, x, y, d, false);
    visit((y + DY[d]) * m.w + x + DX[d]);
  }
}

/** Step 4: open a fraction of dead ends, preferring to join two dead ends together. */
export function braid(m: Maze, rng: Rng, fraction: number, locks: Locks): void {
  const deadEnds: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) if (openings(m, cx(m, i), cy(m, i)) === 1) deadEnds.push(i);
  rng.shuffle(deadEnds);
  const count = Math.round(deadEnds.length * fraction);
  for (let k = 0; k < count; k++) {
    const c = deadEnds[k];
    const x = cx(m, c);
    const y = cy(m, c);
    if (openings(m, x, y) !== 1) continue; // already fixed by an earlier opening
    const cands = openable(m, locks, x, y);
    if (!cands.length) continue;
    const toDeadEnd = cands.filter((d) => openings(m, x + DX[d], y + DY[d]) === 1);
    setWall(m, x, y, rng.pick(toDeadEnd.length ? toDeadEnd : cands), false);
  }
}

/** The 3×3 Rune Altar chamber in the middle of the floor, with a door on each side (§4.3). */
function placeAltarRoom(m: Maze, locks: Locks): Cell {
  const ax = m.w >> 1;
  const ay = m.h >> 1;
  for (let y = ay - 1; y <= ay + 1; y++) {
    for (let x = ax - 1; x <= ax + 1; x++) {
      m.flags[y * m.w + x] |= FLAG_ROOM;
      if (x < ax + 1) setWall(m, x, y, E, false);
      if (y < ay + 1) setWall(m, x, y, S, false);
      lockCell(m, locks, y * m.w + x);
    }
  }
  setWall(m, ax, ay - 1, N, false);
  setWall(m, ax, ay + 1, S, false);
  setWall(m, ax - 1, ay, W, false);
  setWall(m, ax + 1, ay, E, false);
  m.flags[ay * m.w + ax] |= FLAG_ALTAR;
  return { x: ax, y: ay };
}

/**
 * Step 5 (revised after play-testing: "too many sigils"). Only a few junctions become
 * sigils (about one per `cellsPerSigil` cells), spread out by farthest-point sampling along
 * paths. The safe-zone guarantee is then met by opening walls (ensureCoverage), and only if
 * that is impossible is another sigil added near the worst cell.
 */
function chooseSigils(
  m: Maze,
  locks: Locks,
  rng: Rng,
  maxDist: number,
  forced: number[],
  cellsPerSigil: number,
): number[] {
  const n = m.w * m.h;
  const blocked = (c: number) => (m.flags[c] & (FLAG_ROOM | FLAG_VAULT)) !== 0;
  const chosen = [...forced];
  const want = Math.max(forced.length + 1, Math.round(n / cellsPerSigil));
  const cands: number[] = [];
  for (let i = 0; i < n; i++) if (!blocked(i) && openings(m, cx(m, i), cy(m, i)) >= 3) cands.push(i);
  rng.shuffle(cands);
  while (chosen.length < want) {
    const dist = bfs(m, chosen);
    let best = -1;
    for (const c of cands) if (!chosen.includes(c) && (best < 0 || dist[c] > dist[best])) best = c;
    if (best < 0) break;
    chosen.push(best);
  }
  // sigil walls must not be opened by the coverage pass (a sigil keeps its shape)
  const tmpLocks: Locks = { east: locks.east.slice(), south: locks.south.slice() };
  chosen.forEach((c) => lockCell(m, tmpLocks, c));
  for (let guard = 0; guard < n && !ensureCoverage(m, tmpLocks, chosen, maxDist); guard++) {
    // opening walls was not enough: add a sigil at the junction nearest the worst cell
    const dist = bfs(m, chosen);
    let worst = 0;
    for (let i = 0; i < n; i++) if (dist[i] > dist[worst]) worst = i;
    const near = bfs(m, [worst]);
    let target = -1;
    for (let i = 0; i < n; i++) {
      if (near[i] < 0 || blocked(i) || chosen.includes(i)) continue;
      const o = openings(m, cx(m, i), cy(m, i));
      if (o < 3 && o + openable(m, tmpLocks, cx(m, i), cy(m, i)).length < 3) continue;
      if (target < 0 || near[i] < near[target]) target = i;
    }
    if (target < 0) break;
    const x = cx(m, target);
    const y = cy(m, target);
    while (openings(m, x, y) < 3) setWall(m, x, y, rng.pick(openable(m, tmpLocks, x, y)), false);
    chosen.push(target);
    lockCell(m, tmpLocks, target);
  }
  return chosen;
}

/** Farthest-point choice of dead ends for the Rune Vaults (far from the start, the altar and each other). */
function chooseVaults(m: Maze, rng: Rng, count: number, avoid: number[]): number[] {
  const n = m.w * m.h;
  const deadEnds: number[] = [];
  for (let i = 0; i < n; i++) {
    if (m.flags[i] & (FLAG_ROOM | FLAG_SIGIL)) continue;
    if (openings(m, cx(m, i), cy(m, i)) === 1) deadEnds.push(i);
  }
  rng.shuffle(deadEnds);
  const minDist = new Int32Array(n).fill(1 << 30);
  const tmp = new Int32Array(n);
  const addSource = (s: number) => {
    bfs(m, [s], Infinity, tmp);
    for (let i = 0; i < n; i++) if (tmp[i] >= 0 && tmp[i] < minDist[i]) minDist[i] = tmp[i];
  };
  avoid.forEach(addSource);
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    let best = -1;
    for (const c of deadEnds) if (!out.includes(c) && (best < 0 || minDist[c] > minDist[best])) best = c;
    if (best < 0) break;
    out.push(best);
    addSource(best);
  }
  return out;
}

function placeSconces(m: Maze, locks: Locks, rng: Rng, density: number): Sconce[] {
  const cells: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) {
    if (m.flags[i] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)) continue;
    if (openings(m, cx(m, i), cy(m, i)) <= 2) cells.push(i);
  }
  rng.shuffle(cells);
  const want = Math.max(1, Math.round((m.w * m.h * density) / 100));
  const out: Sconce[] = [];
  for (const c of cells) {
    if (out.length >= want) break;
    const x = cx(m, c);
    const y = cy(m, c);
    // keep sconces apart so they work as landmarks
    if (out.some((s) => Math.abs(s.x - x) + Math.abs(s.y - y) < 4)) continue;
    const walls = DIRS.filter((d) => hasWall(m, x, y, d));
    if (!walls.length) continue;
    const dir = rng.pick(walls);
    m.flags[c] |= FLAG_SCONCE;
    lockWall(m, locks, x, y, dir); // the sconce's wall survives every Shift
    out.push({ x, y, dir });
  }
  return out;
}

export function isConnected(m: Maze): boolean {
  const dist = bfs(m, [0]);
  for (let i = 0; i < dist.length; i++) if (dist[i] < 0) return false;
  return true;
}

/**
 * Safe-zone guarantee for a new layout (§5.3 step 4): while some cell is more than maxDist
 * steps from every sigil, open the unlocked wall that shortens the worst distance the most.
 */
export function ensureCoverage(m: Maze, locks: Locks, sigils: number[], maxDist: number): boolean {
  for (let iter = 0; iter < m.w * m.h; iter++) {
    const dist = bfs(m, sigils);
    let bestGain = 0;
    let bx = -1;
    let by = -1;
    let bd: Dir = N;
    let uncovered = false;
    for (let c = 0; c < dist.length; c++) {
      if (dist[c] >= 0 && dist[c] <= maxDist) continue;
      uncovered = true;
      const dc = dist[c] < 0 ? 1 << 20 : dist[c];
      const x = cx(m, c);
      const y = cy(m, c);
      for (const d of openable(m, locks, x, y)) {
        const dn = dist[(y + DY[d]) * m.w + x + DX[d]];
        if (dn < 0) continue;
        const gain = dc - (dn + 1);
        if (gain > bestGain) {
          bestGain = gain;
          bx = x;
          by = y;
          bd = d;
        }
      }
    }
    if (!uncovered) return true;
    if (bestGain > 0) {
      setWall(m, bx, by, bd, false);
      continue;
    }
    // No single wall helps (a whole pocket is far away): open a route instead, from the
    // farthest cell to covered ground through walls that may change.
    let worst = -1;
    let worstD = -1;
    for (let c = 0; c < dist.length; c++) {
      const d = dist[c] < 0 ? 1 << 20 : dist[c];
      if (d > maxDist && d > worstD) {
        worstD = d;
        worst = c;
      }
    }
    if (worst < 0 || !openRoute(m, locks, dist, worst)) return false;
  }
  return false;
}

/**
 * Opens the walls along the shortest route from cell `from` to already-covered ground, moving
 * through open edges and through any wall that is not locked. Such a route always exists within
 * the coverage limit during a Shift: locked walls never change, and the floor's first layout
 * (which used only those edges and some unlocked ones) covered every cell.
 */
function openRoute(m: Maze, locks: Locks, dist: Int32Array, from: number): boolean {
  const n = m.w * m.h;
  const steps = new Int32Array(n).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  queue[tail++] = from;
  steps[from] = 0;
  let best = -1;
  let bestCost = Infinity;
  while (head < tail) {
    const c = queue[head++];
    if (steps[c] >= bestCost) break;
    if (dist[c] >= 0 && dist[c] + steps[c] < bestCost) {
      bestCost = dist[c] + steps[c];
      best = c;
    }
    const x = cx(m, c);
    const y = cy(m, c);
    for (const d of DIRS) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (!inBounds(m, nx, ny) || (hasWall(m, x, y, d) && isLocked(m, locks, x, y, d))) continue;
      const nb = ny * m.w + nx;
      if (steps[nb] >= 0) continue;
      steps[nb] = steps[c] + 1;
      prev[nb] = c;
      queue[tail++] = nb;
    }
  }
  if (best < 0) return false;
  for (let c = best; c !== from; c = prev[c]) {
    const p = prev[c];
    const d: Dir = c === p + 1 ? E : c === p - 1 ? W : c === p + m.w ? S : N;
    if (hasWall(m, cx(m, p), cy(m, p), d)) setWall(m, cx(m, p), cy(m, p), d, false);
  }
  return true;
}

export function generateFloor(opts: GenOptions): Floor {
  for (let attempt = 0; attempt < 20; attempt++) {
    const f = tryGenerate(opts, attempt);
    if (f) return f;
  }
  throw new Error(`could not generate a floor for seed ${opts.seed}`);
}

function tryGenerate(opts: GenOptions, attempt: number): Floor | null {
  const rng = new Rng((opts.seed + attempt * 0x9e3779b1) >>> 0);
  const m = createMaze(opts.w, opts.h);
  const locks = createLocks(m);
  const altar = placeAltarRoom(m, locks);
  const altarCell = altar.y * m.w + altar.x;
  carve(m, rng, locks);
  braid(m, rng, opts.braid, locks);

  const sigils = chooseSigils(m, locks, rng, opts.maxSigilDist, [altarCell], opts.cellsPerSigil ?? 65);
  for (const s of sigils) {
    m.flags[s] |= FLAG_SIGIL;
    lockCell(m, locks, s);
  }

  // Start on the sigil nearest to a random corner, so the whole maze lies ahead.
  const corner = rng.int(4);
  const kx = corner & 1 ? m.w - 1 : 0;
  const ky = corner & 2 ? m.h - 1 : 0;
  let spawn = sigils.find((s) => s !== altarCell) ?? altarCell;
  for (const s of sigils) {
    if (s === altarCell) continue;
    const d = Math.abs(cx(m, s) - kx) + Math.abs(cy(m, s) - ky);
    if (d < Math.abs(cx(m, spawn) - kx) + Math.abs(cy(m, spawn) - ky)) spawn = s;
  }

  const want = opts.vaults ?? 3;
  const vaults = chooseVaults(m, rng, want, [spawn, altarCell]);
  if (vaults.length < want) return null;
  for (const v of vaults) {
    m.flags[v] |= FLAG_VAULT;
    lockCell(m, locks, v);
  }

  const sconces = placeSconces(m, locks, new Rng(opts.seed ^ 0x5c0ce), opts.sconceDensity ?? 3);
  if (!isConnected(m)) return null;
  return {
    seed: opts.seed,
    maze: m,
    locks,
    braid: opts.braid,
    maxSigilDist: opts.maxSigilDist,
    sigils,
    sconces,
    spawn: { x: cx(m, spawn), y: cy(m, spawn) },
    altar,
    vaults: vaults.map((v) => ({ x: cx(m, v), y: cy(m, v) })),
  };
}
