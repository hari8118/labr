import { Rng } from './rng';
import { bfs, FLAG_ROOM, FLAG_SIGIL, FLAG_VAULT, openings, type Maze } from './maze/grid';
import type { Floor } from './maze/generate';
import { ITEMS, TIER_ODDS, type ItemKind, type ItemTier } from './content';

export interface ItemSpawn {
  cell: number;
  kind: ItemKind;
}

const LOOSE: ItemKind[] = (Object.keys(ITEMS) as ItemKind[]).filter((k) => ITEMS[k].weight > 0);
const TIERS: ItemTier[] = ['common', 'uncommon', 'rare'];

export interface RollOptions {
  /** Rare odds in % (10 normally, 7 on Hard and Hardcore, §9.7). */
  rare?: number;
  /** Lowest tier allowed (Cache Nooks give Uncommon or better). */
  minTier?: ItemTier;
  /** Kinds that must not come out (a second satchel, for example). */
  exclude?: readonly ItemKind[];
  /** Spawn weight multipliers (each world favours some items, §6). */
  boost?: Partial<Record<ItemKind, number>>;
}

/** §9.7: pick a tier (Common 60 / Uncommon 30 / Rare 10), then an item by weight within it. */
export function rollTier(rng: Rng, o: RollOptions = {}): ItemTier {
  const min = TIERS.indexOf(o.minTier ?? 'common');
  const odds = TIERS.map((t, i) => (i < min ? 0 : t === 'rare' ? (o.rare ?? TIER_ODDS.rare) : TIER_ODDS[t]));
  let r = rng.next() * odds.reduce((a, b) => a + b, 0);
  for (let i = 0; i < TIERS.length; i++) {
    r -= odds[i];
    if (r <= 0 && odds[i] > 0) return TIERS[i];
  }
  return TIERS[TIERS.length - 1];
}

export function rollItem(rng: Rng, o: RollOptions = {}): ItemKind {
  const tier = rollTier(rng, o);
  let pool = LOOSE.filter((k) => ITEMS[k].tier === tier && !o.exclude?.includes(k));
  if (!pool.length) pool = LOOSE.filter((k) => !o.exclude?.includes(k));
  const weight = (k: ItemKind) => ITEMS[k].weight * (o.boost?.[k] ?? 1);
  const total = pool.reduce((s, k) => s + weight(k), 0);
  let r = rng.next() * total;
  for (const k of pool) {
    r -= weight(k);
    if (r <= 0) return k;
  }
  return pool[0];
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
 * so nobody has to fight with bare fists for long, and every floor has at least one spare Torch
 * and Night Goggles one or two steps from the start (v0.6).
 */
export function placeItems(floor: Floor, seed: number, count: number, taken = new Set<number>(), o: RollOptions = {}): ItemSpawn[] {
  const m = floor.maze;
  const rng = new Rng(seed);
  const fromSpawn = bfs(m, [floor.spawn.y * m.w + floor.spawn.x]);
  const out: ItemSpawn[] = [];
  const place = (kind: ItemKind, ok: (c: number) => boolean) => {
    const cells = itemCells(m, taken).filter(ok);
    if (!cells.length) return;
    const c = rng.pick(cells);
    out.push({ cell: c, kind });
    taken.add(c);
  };
  place('bat', (c) => fromSpawn[c] >= 3 && fromSpawn[c] <= 7);
  place('torch', (c) => fromSpawn[c] >= 6);
  // night vision near the start (v0.6 play-test request): goggles one or two steps away
  place('goggles', (c) => fromSpawn[c] >= 1 && fromSpawn[c] <= 2);
  out.push(...scatterItems(m, rng, count - out.length, taken, (c) => fromSpawn[c] >= 3, o));
  return out;
}

/** Dead ends that are free (no sigil, room, vault or item): for chests and the Lore Stone. */
export function deadEnds(m: Maze, taken: Set<number>): number[] {
  return itemCells(m, taken).filter((c) => openings(m, c % m.w, (c / m.w) | 0) === 1);
}

/**
 * Cache Nooks (§4.3): stone chests in dead ends, at least 5 steps from the start.
 * 2 on Floor 1, one more every two floors.
 */
export function placeChests(floor: Floor, seed: number, floorNo: number, taken: Set<number>): number[] {
  const m = floor.maze;
  const rng = new Rng(seed);
  const fromSpawn = bfs(m, [floor.spawn.y * m.w + floor.spawn.x]);
  const cells = rng.shuffle(deadEnds(m, taken).filter((c) => fromSpawn[c] >= 5));
  const out = cells.slice(0, 2 + Math.floor((floorNo - 1) / 2));
  out.forEach((c) => taken.add(c));
  return out;
}

/** One Lore Stone per floor, in the farthest-off dead end it can find. */
export function placeLore(floor: Floor, seed: number, taken: Set<number>): number {
  const m = floor.maze;
  const rng = new Rng(seed);
  const fromSpawn = bfs(m, [floor.spawn.y * m.w + floor.spawn.x]);
  const cells = deadEnds(m, taken).filter((c) => fromSpawn[c] >= 0);
  if (!cells.length) return -1;
  const far = Math.max(...cells.map((c) => fromSpawn[c]));
  const c = rng.pick(cells.filter((x) => fromSpawn[x] >= far * 0.6));
  taken.add(c);
  return c;
}

/** Items that appear after a Shift ("the labyrinth gives and takes", §9.7). */
export function scatterItems(
  m: Maze,
  rng: Rng,
  count: number,
  taken: Set<number>,
  allow: (cell: number) => boolean = () => true,
  o: RollOptions = {},
): ItemSpawn[] {
  const cells = itemCells(m, taken).filter(allow);
  const out: ItemSpawn[] = [];
  for (let k = 0; k < count && cells.length; k++) {
    const i = weightedPick(m, rng, cells);
    const cell = cells[i];
    cells.splice(i, 1);
    taken.add(cell);
    out.push({ cell, kind: rollItem(rng, o) });
  }
  return out;
}
