import { describe, expect, it } from 'vitest';
import {
  bfs,
  CELL,
  FLOOR_PRESETS,
  generateFloor,
  hasWall,
  isConnected,
  openings,
  raycastWalls,
  resolveCircle,
  createMaze,
  setWall,
  E,
  S,
} from '../src';

const SEEDS = 400;

describe('maze generation', () => {
  it('is deterministic for a seed', () => {
    const a = generateFloor({ ...FLOOR_PRESETS.floor1, seed: 1234 });
    const b = generateFloor({ ...FLOOR_PRESETS.floor1, seed: 1234 });
    expect(a.maze.east).toEqual(b.maze.east);
    expect(a.maze.south).toEqual(b.maze.south);
    expect(a.sconces).toEqual(b.sconces);
  });

  for (const [name, preset] of Object.entries(FLOOR_PRESETS)) {
    it(`${name}: connected, sigils are junctions, safe-zone guarantee holds (${SEEDS} seeds)`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const f = generateFloor({ ...preset, seed });
        const m = f.maze;
        expect(isConnected(m)).toBe(true);
        expect(f.sigils.length).toBeGreaterThan(0);
        for (const s of f.sigils) expect(openings(m, s % m.w, (s / m.w) | 0)).toBeGreaterThanOrEqual(3);
        const dist = bfs(m, f.sigils);
        let max = 0;
        for (const d of dist) max = Math.max(max, d);
        expect(max).toBeLessThanOrEqual(preset.maxSigilDist);
        expect(f.maze.flags[f.spawn.y * m.w + f.spawn.x] & 1).toBe(1);
        for (const sc of f.sconces) expect(hasWall(m, sc.x, sc.y, sc.dir)).toBe(true);
      }
    });
  }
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
