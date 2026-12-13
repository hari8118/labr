import { Rng } from './rng';
import { bfs, FLAG_ROOM, FLAG_SIGIL, FLAG_VAULT, openings, type Maze } from './maze/grid';
import type { Floor } from './maze/generate';
import { ITEMS, type ItemKind } from './content';

export interface ItemSpawn {
  cell: number;
  kind: ItemKind;
}

const LOOSE: ItemKind[] = (Object.keys(ITEMS) as ItemKind[]).filter((k) => ITEMS[k].weight > 0);

export function rollItem(rng: Rng): ItemKind {
  const total = LOOSE.reduce((s, k) => s + ITEMS[k].weight, 0);
  let r = rng.next() * total;
  for (const k of LOOSE) {
    r -= ITEMS[k].weight;
    if (r <= 0) return k;
  }
  return LOOSE[0];
}

/** Cells where loose items may lie: never on sigils, in the altar chamber or in vaults (§9.7). */
function itemCells(m: Maze, taken: Set<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) {
    if (taken.has(i) || m.flags[i] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)) continue;
    out.push(i);
  }
  return out;
}

function weightedPick(m: Maze, rng: Rng, cells: number[]): number {
  // dead ends count double: exploring risky spots pays off
  const w = cells.map((c) => (openings(m, c % m.w, (c / m.w) | 0) === 1 ? 2 : 1));
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < cells.length; i++) {
    r -= w[i];
    if (r <= 0) return i;
  }
  return cells.length - 1;
}

/**
 * Loose items for a new floor. The first is always a Baseball Bat a few steps from the start,
 * so nobody has to fight with bare fists for long.
 */
export function placeItems(floor: Floor, seed: number, count: number, taken = new Set<number>()): ItemSpawn[] {
  const m = floor.maze;
  const rng = new Rng(seed);
  const fromSpawn = bfs(m, [floor.spawn.y * m.w + floor.spawn.x]);
  const out: ItemSpawn[] = [];
  const near = itemCells(m, taken).filter((c) => fromSpawn[c] >= 3 && fromSpawn[c] <= 7);
  if (near.length) {
    const c = rng.pick(near);
    out.push({ cell: c, kind: 'bat' });
    taken.add(c);
  }
  out.push(...scatterItems(m, rng, count - out.length, taken, (c) => fromSpawn[c] >= 3));
  return out;
}

/** Items that appear after a Shift ("the labyrinth gives and takes", §9.7). */
export function scatterItems(
  m: Maze,
  rng: Rng,
  count: number,
  taken: Set<number>,
  allow: (cell: number) => boolean = () => true,
): ItemSpawn[] {
  const cells = itemCells(m, taken).filter(allow);
  const out: ItemSpawn[] = [];
  for (let k = 0; k < count && cells.length; k++) {
    const i = weightedPick(m, rng, cells);
    const cell = cells[i];
    cells.splice(i, 1);
    taken.add(cell);
    out.push({ cell, kind: rollItem(rng) });
  }
  return out;
}
