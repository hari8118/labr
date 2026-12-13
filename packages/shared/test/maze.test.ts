import { describe, expect, it } from 'vitest';
import {
  bfs,
  CELL,
  countChanges,
  createMaze,
  E,
  FLAG_ALTAR,
  FLAG_ROOM,
  FLAG_SIGIL,
  FLAG_VAULT,
  FLOORS,
  type Floor,
  generateFloor,
  hasWall,
  isConnected,
  openings,
  placeItems,
  raycastWalls,
  relayout,
  resolveCircle,
  S,
  setWall,
} from '../src';

/**
 * Seeds per floor. The plan (§26) asks for 10,000: run `npm run test:long` (LD_SEEDS=10000).
 * The everyday run uses 150 so it stays quick.
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = Math.max(1, Number(env.LD_SEEDS ?? 150));
/** Seeds for the multi-Shift test (each one runs 5 Shifts on 3 floor sizes). */
const SHIFT_SEEDS = Math.max(40, Math.round(SEEDS / 10));
const gen = (n: number, seed: number) => generateFloor({ ...FLOORS[n], seed });

/** Everything a layout must satisfy (§4, §5.4). Returns the first problem found, or null. */
function layoutProblem(f: Floor): string | null {
  const m = f.maze;
  if (!isConnected(m)) return 'not connected';
  // every sigil is a junction, and every cell is close to one
  for (const s of f.sigils) {
    if (!(m.flags[s] & FLAG_SIGIL)) return `sigil ${s} has no flag`;
    if (openings(m, s % m.w, (s / m.w) | 0) < 3) return `sigil ${s} is not a junction`;
  }
  const dist = bfs(m, f.sigils);
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] < 0) return `cell ${i} cannot reach a sigil`;
    if (dist[i] > f.maxSigilDist) return `cell ${i} is ${dist[i]} steps from a sigil (max ${f.maxSigilDist})`;
  }
  // vaults stay dead ends, the altar chamber stays open inside with 4 doors
  for (const v of f.vaults) if (openings(m, v.x, v.y) !== 1) return `vault ${v.x},${v.y} is not a dead end`;
  const { x, y } = f.altar;
  if (openings(m, x, y) !== 4) return 'altar cell is not open on 4 sides';
  if (!(m.flags[y * m.w + x] & FLAG_ALTAR)) return 'altar has no flag';
  for (const sc of f.sconces) if (!hasWall(m, sc.x, sc.y, sc.dir)) return `sconce ${sc.x},${sc.y} has no wall`;
  return null;
}

function checkLayout(f: Floor, label = ''): void {
  const problem = layoutProblem(f);
  if (problem) expect.fail(`${label} ${problem}`);
}

describe('floor generation', () => {
  it('is deterministic for a seed', () => {
    const a = gen(0, 1234);
    const b = gen(0, 1234);
    expect(a.maze.east).toEqual(b.maze.east);
    expect(a.maze.south).toEqual(b.maze.south);
    expect(a.sigils).toEqual(b.sigils);
    expect(a.vaults).toEqual(b.vaults);
  });

  FLOORS.forEach((spec, i) => {
    it(`floor ${i + 1} (${spec.w}×${spec.h}): valid layout, few sigils, 3 vaults far apart (${SEEDS} seeds)`, { timeout: 60000 + SEEDS * 60 }, () => {
      let sigilTotal = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const f = gen(i, seed);
        checkLayout(f, `floor ${i + 1} seed ${seed}:`);
        const m = f.maze;
        sigilTotal += f.sigils.length;
        const spawn = f.spawn.y * m.w + f.spawn.x;
        if (f.vaults.length !== 3) expect.fail(`seed ${seed}: ${f.vaults.length} vaults`);
        if (!(m.flags[spawn] & FLAG_SIGIL) || m.flags[spawn] & FLAG_ROOM) expect.fail(`seed ${seed}: bad spawn`);
        const fromSpawn = bfs(m, [spawn]);
        for (const v of f.vaults) if (fromSpawn[v.y * m.w + v.x] < 6) expect.fail(`seed ${seed}: vault too close to the start`);
      }
      // sparse safe zones (play-test feedback): on average one sigil per 50+ cells
      const avg = sigilTotal / SEEDS;
      expect(avg).toBeLessThan((spec.w * spec.h) / 50);
    });
  });
});

describe('the Shift', () => {
  it(`keeps locked walls, coverage and connectivity over 5 shifts (${SHIFT_SEEDS} seeds × 3 floors)`, { timeout: 120000 + SHIFT_SEEDS * 400 }, () => {
    for (const n of [0, 2, 5]) {
      for (let seed = 1; seed <= SHIFT_SEEDS; seed++) {
        const f = gen(n, seed);
        for (let k = 1; k <= 5; k++) {
          const next = relayout(f, k);
          for (let i = 0; i < next.east.length; i++) {
            if (f.locks.east[i] && next.east[i] !== f.maze.east[i]) expect.fail(`seed ${seed} shift ${k}: a locked wall moved`);
            if (f.locks.south[i] && next.south[i] !== f.maze.south[i]) expect.fail(`seed ${seed} shift ${k}: a locked wall moved`);
          }
          if (countChanges(f.maze, next) <= f.maze.w * 2) expect.fail(`seed ${seed} shift ${k}: hardly anything moved`);
          f.maze = next;
          checkLayout(f, `floor ${n + 1} seed ${seed} shift ${k}:`);
        }
      }
    }
  });

  it('always moves the walls, even where a far pocket needs a whole route opened', () => {
    // these used to fail every attempt and leave the maze unchanged (found by the 10,000-seed run)
    for (const [n, seed, shifts] of [[0, 77, 3], [0, 292, 2], [1, 400, 4], [2, 309, 5], [5, 383, 4]]) {
      const f = gen(n, seed);
      for (let k = 1; k <= shifts; k++) {
        const next = relayout(f, k);
        expect(countChanges(f.maze, next)).toBeGreaterThan(f.maze.w * 2);
        f.maze = next;
        checkLayout(f, `floor ${n + 1} seed ${seed} shift ${k}:`);
      }
    }
  });

  it('is deterministic for (seed, shift number)', () => {
    const a = relayout(gen(0, 77), 3);
    const b = relayout(gen(0, 77), 3);
    expect(a.east).toEqual(b.east);
    expect(a.south).toEqual(b.south);
  });
});

describe('items', () => {
  it('never spawn on sigils, the altar chamber or vaults; a bat lies near the start', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const f = gen(0, seed);
      const items = placeItems(f, seed, FLOORS[0].items);
      expect(items.length).toBe(FLOORS[0].items);
      expect(new Set(items.map((i) => i.cell)).size).toBe(items.length);
      for (const it of items) expect(f.maze.flags[it.cell] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)).toBe(0);
      expect(items[0].kind).toBe('bat');
    }
  });
});

describe('collision', () => {
  // 2x1 maze with a wall between the two cells
  const m = createMaze(2, 1);
  it('blocks walking through a wall', () => {
    const p = { x: CELL - 0.1, z: CELL / 2 };
    resolveCircle(m, p, 0.35);
    expect(p.x).toBeLessThanOrEqual(CELL - 0.25 - 0.35 + 1e-6);
  });
  it('lets you through an opening', () => {
    const open = createMaze(2, 1);
    setWall(open, 0, 0, E, false);
    const p = { x: CELL, z: CELL / 2 };
    expect(resolveCircle(open, p, 0.35)).toBe(false);
    expect(p.x).toBe(CELL);
  });
  it('raycast stops at the wall', () => {
    const t = raycastWalls(m, CELL / 2, CELL / 2, 1, 0, 10);
    expect(t).toBeCloseTo(CELL / 2 - 0.25, 5);
    const m2 = createMaze(1, 2);
    setWall(m2, 0, 0, S, false);
    expect(raycastWalls(m2, CELL / 2, CELL / 2, 0, 1, 3)).toBe(3);
  });
});
