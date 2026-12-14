import { Rng } from './rng';
import { DIRS, DX, DY, FLAG_ROOM, FLAG_SIGIL, FLAG_VAULT, hasWall, openings, type Maze } from './maze/grid';

/**
 * Dungeon traps. They sit in corridor cells and are set off by whoever walks in (player or monster),
 * so they can be used against the skeletons too. Each Shift re-sets them in new places.
 *
 * - spikes: a pressure plate. Step on it and spikes shoot up a moment later.
 * - darts: a pressure plate. Darts fly out of the side walls across the corridor.
 * - fire: a floor grate that breathes fire on a cycle (a hiss and sparks warn you first).
 * - rocks: a cracked ceiling. Walk under it and it comes down (once), dust trickles first.
 */
export type TrapKind = 'spikes' | 'darts' | 'fire' | 'rocks';

export interface TrapDef {
  name: string;
  /** Damage per hit (fire: per second). */
  damage: number;
  /** Seconds from the trigger to the hit. */
  delay: number;
  /** Seconds the danger lasts once it hits. */
  active: number;
  /** Seconds before it can fire again (Infinity = once until the next Shift). */
  rearm: number;
  /** First floor it appears on. */
  fromFloor: number;
  weight: number;
}

export const TRAPS: Record<TrapKind, TrapDef> = {
  spikes: { name: 'Spike plate', damage: 25, delay: 0.4, active: 0.9, rearm: 3, fromFloor: 1, weight: 4 },
  darts: { name: 'Dart wall', damage: 16, delay: 0.25, active: 0.35, rearm: 2.5, fromFloor: 1, weight: 3 },
  rocks: { name: 'Falling rocks', damage: 35, delay: 0.75, active: 0.4, rearm: Infinity, fromFloor: 1, weight: 2 },
  fire: { name: 'Fire vent', damage: 22, delay: 0.9, active: 1.6, rearm: 3.5, fromFloor: 2, weight: 3 },
};

/** How many traps on a floor. */
export function trapCount(floor: number): number {
  return Math.min(16, 3 + floor * 2);
}

export interface TrapSpawn {
  cell: number;
  kind: TrapKind;
  /** Darts fly along this axis (0 = east-west, 1 = north-south), from the walls on both sides. */
  axis: 0 | 1;
}

/**
 * Trap cells: corridors only (exactly two openings), never sigils, the altar chamber or vaults,
 * never in `avoid` (the start area, the player's surroundings), and never next to each other.
 */
export function placeTraps(m: Maze, seed: number, count: number, floor: number, avoid: Set<number>): TrapSpawn[] {
  const rng = new Rng(seed);
  const kinds = (Object.keys(TRAPS) as TrapKind[]).filter((k) => TRAPS[k].fromFloor <= floor);
  const total = kinds.reduce((s, k) => s + TRAPS[k].weight, 0);
  const cells: number[] = [];
  for (let i = 0; i < m.w * m.h; i++) {
    if (avoid.has(i) || m.flags[i] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)) continue;
    if (openings(m, i % m.w, (i / m.w) | 0) !== 2) continue;
    cells.push(i);
  }
  rng.shuffle(cells);
  const out: TrapSpawn[] = [];
  const blocked = new Set<number>();
  for (const c of cells) {
    if (out.length >= count) break;
    if (blocked.has(c)) continue;
    const x = c % m.w;
    const y = (c / m.w) | 0;
    let r = rng.next() * total;
    let kind = kinds[0];
    for (const k of kinds) {
      r -= TRAPS[k].weight;
      if (r <= 0) {
        kind = k;
        break;
      }
    }
    // darts need walls on both sides of the corridor: a straight corridor cell
    const ns = !hasWall(m, x, y, 0) && !hasWall(m, x, y, 2);
    const ew = !hasWall(m, x, y, 1) && !hasWall(m, x, y, 3);
    if (kind === 'darts' && !ns && !ew) kind = 'spikes';
    // the darts cross the corridor: a north-south corridor gets east-west darts
    const axis: 0 | 1 = ns ? 0 : 1;
    out.push({ cell: c, kind, axis });
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) blocked.add((y + dy) * m.w + x + dx);
  }
  return out;
}

/** Cells within `steps` of a cell along open paths (to keep traps away from the player). */
export function nearCells(m: Maze, cell: number, steps: number): Set<number> {
  const out = new Set<number>([cell]);
  let frontier = [cell];
  for (let s = 0; s < steps; s++) {
    const next: number[] = [];
    for (const c of frontier) {
      const x = c % m.w;
      const y = (c / m.w) | 0;
      for (const d of DIRS) {
        if (hasWall(m, x, y, d)) continue;
        const n = (y + DY[d]) * m.w + x + DX[d];
        if (!out.has(n)) {
          out.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return out;
}
