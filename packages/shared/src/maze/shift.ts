import { Rng } from '../rng';
import { createMaze, type Maze } from './grid';
import { braid, carve, ensureCoverage, isConnected, type Floor } from './generate';

/**
 * The Shift's re-layout (GAME_DESIGN.md §5.3). Locked walls (sigils, the altar chamber,
 * Rune Vaults and sconce walls) keep their state; every other wall is carved anew.
 * The result is connected and every cell stays within maxSigilDist steps of a sigil.
 * Deterministic for (floor seed, shift number), so co-op clients can agree on it.
 */
export function relayout(floor: Floor, shiftIndex: number): Maze {
  const old = floor.maze;
  for (let attempt = 0; attempt < 24; attempt++) {
    const rng = new Rng((Math.imul(floor.seed ^ 0x51f7, 0x2c1b3c6d) + shiftIndex * 7919 + attempt * 104729) >>> 0);
    const m = createMaze(old.w, old.h);
    m.flags = old.flags;
    for (let i = 0; i < m.east.length; i++) {
      if (floor.locks.east[i]) m.east[i] = old.east[i];
      if (floor.locks.south[i]) m.south[i] = old.south[i];
    }
    carve(m, rng, floor.locks);
    braid(m, rng, floor.braid, floor.locks);
    if (!ensureCoverage(m, floor.locks, floor.sigils, floor.maxSigilDist)) continue;
    if (!isConnected(m)) continue;
    return m;
  }
  return { ...old, east: old.east.slice(), south: old.south.slice() };
}

/** How many interior walls differ between two layouts. */
export function countChanges(a: Maze, b: Maze): number {
  let n = 0;
  for (let i = 0; i < a.east.length; i++) n += (a.east[i] ^ b.east[i]) + (a.south[i] ^ b.south[i]);
  return n;
}
