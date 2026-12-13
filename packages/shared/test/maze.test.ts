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

const SEEDS = 150;
const gen = (n: number, seed: number) => generateFloor({ ...FLOORS[n], seed });

function checkLayout(f: Floor): void {
  const m = f.maze;
  expect(isConnected(m)).toBe(true);
  // every sigil is a junction, and every cell is close to one
  for (const s of f.sigils) {
    expect(m.flags[s] & FLAG_SIGIL).toBeTruthy();
    expect(openings(m, s % m.w, (s / m.w) | 0)).toBeGreaterThanOrEqual(3);
  }
  const dist = bfs(m, f.sigils);
  for (const d of dist) {
    expect(d).toBeGreaterThanOrEqual(0);
    expect(d).toBeLessThanOrEqual(f.maxSigilDist);
  }
  // vaults stay dead ends, the altar chamber stays open inside with 4 doors
  for (const v of f.vaults) expect(openings(m, v.x, v.y)).toBe(1);
  const { x, y } = f.altar;
  expect(openings(m, x, y)).toBe(4);
  expect(m.flags[y * m.w + x] & FLAG_ALTAR).toBeTruthy();
  for (const sc of f.sconces) expect(hasWall(m, sc.x, sc.y, sc.dir)).toBe(true);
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
    it(`floor ${i + 1} (${spec.w}×${spec.h}): valid layout, few sigils, 3 vaults far apart (${SEEDS} seeds)`, { timeout: 60000 }, () => {
      let sigilTotal = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const f = gen(i, seed);
        checkLayout(f);
        const m = f.maze;
        sigilTotal += f.sigils.length;
        expect(f.vaults.length).toBe(3);
        expect(m.flags[f.spawn.y * m.w + f.spawn.x] & FLAG_SIGIL).toBeTruthy();
        expect(m.flags[f.spawn.y * m.w + f.spawn.x] & FLAG_ROOM).toBeFalsy();
        const fromSpawn = bfs(m, [f.spawn.y * m.w + f.spawn.x]);
        for (const v of f.vaults) expect(fromSpawn[v.y * m.w + v.x]).toBeGreaterThanOrEqual(6);
      }
      // sparse safe zones (play-test feedback): on average one sigil per 50+ cells
      const avg = sigilTotal / SEEDS;
      expect(avg).toBeLessThan((spec.w * spec.h) / 50);
    });
  });
});

describe('the Shift', () => {
  it('keeps locked walls, coverage and connectivity over many shifts', { timeout: 120000 }, () => {
    for (const n of [0, 2, 5]) {
      for (let seed = 1; seed <= 40; seed++) {
        const f = gen(n, seed);
        const before = { east: f.maze.east.slice(), south: f.maze.south.slice() };
        for (let k = 1; k <= 5; k++) {
          const next = relayout(f, k);
          for (let i = 0; i < before.east.length; i++) {
            if (f.locks.east[i]) expect(next.east[i]).toBe(f.maze.east[i]);
            if (f.locks.south[i]) expect(next.south[i]).toBe(f.maze.south[i]);
          }
          expect(countChanges(f.maze, next)).toBeGreaterThan(f.maze.w * 2); // a real change
          f.maze = next;
          checkLayout(f);
        }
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
