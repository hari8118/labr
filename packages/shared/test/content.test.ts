import { describe, expect, it } from 'vitest';
import {
  CELL,
  armorDamage,
  bfs,
  DIFFICULTY,
  FLAG_ROOM,
  FLAG_SIGIL,
  FLAG_VAULT,
  floorSpec,
  generateFloor,
  ITEMS,
  KITS,
  MONSTERS,
  nearCells,
  openings,
  placeChests,
  placeItems,
  placeLore,
  placeTraps,
  rollItem,
  Rng,
  SHIELD,
  TRAPS,
  trapCount,
  VEST,
  VISION,
  FIRE_STICK,
  type ItemKind,
} from '../src';

const floorFor = (n: number, seed: number) => generateFloor({ ...floorSpec(n), seed, sconceDensity: 3 });

describe('traps', () => {
  it('sit only in corridors, never on sigils, rooms, vaults or near the start, and never side by side', () => {
    for (let n = 1; n <= 6; n++) {
      for (let seed = 1; seed <= 40; seed++) {
        const f = floorFor(n, seed * 31 + n);
        const m = f.maze;
        const start = f.spawn.y * m.w + f.spawn.x;
        const avoid = nearCells(m, start, 3);
        const traps = placeTraps(m, seed, trapCount(n), n, avoid);
        expect(traps.length).toBeGreaterThan(0);
        expect(traps.length).toBeLessThanOrEqual(trapCount(n));
        const cells = new Set<number>();
        for (const t of traps) {
          expect(m.flags[t.cell] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)).toBe(0);
          expect(avoid.has(t.cell)).toBe(false);
          expect(openings(m, t.cell % m.w, Math.floor(t.cell / m.w))).toBe(2);
          expect(TRAPS[t.kind].fromFloor).toBeLessThanOrEqual(n);
          cells.add(t.cell);
        }
        for (const t of traps) {
          const x = t.cell % m.w;
          const y = Math.floor(t.cell / m.w);
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) if (dx || dy) expect(cells.has((y + dy) * m.w + x + dx)).toBe(false);
        }
      }
    }
  });

  it('are the same for the same seed', () => {
    const f = floorFor(3, 99);
    const a = placeTraps(f.maze, 5, 9, 3, new Set());
    const b = placeTraps(f.maze, 5, 9, 3, new Set());
    expect(a).toEqual(b);
  });

  it('fire vents only from Floor 2', () => {
    const f = floorFor(1, 7);
    for (let s = 0; s < 30; s++) expect(placeTraps(f.maze, s, 8, 1, new Set()).some((t) => t.kind === 'fire')).toBe(false);
  });
});

describe('item spawns', () => {
  it('follow the tiers: about 60% common, 30% uncommon, 10% rare', () => {
    const rng = new Rng(1234);
    const count = { common: 0, uncommon: 0, rare: 0 };
    const N = 20000;
    for (let i = 0; i < N; i++) count[ITEMS[rollItem(rng)].tier]++;
    expect(count.common / N).toBeGreaterThan(0.56);
    expect(count.common / N).toBeLessThan(0.64);
    expect(count.uncommon / N).toBeGreaterThan(0.26);
    expect(count.rare / N).toBeGreaterThan(0.08);
    expect(count.rare / N).toBeLessThan(0.12);
  });

  it('never roll runes or lore stones, and Cache Nooks give Uncommon or better', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 5000; i++) {
      const k = rollItem(rng, { minTier: 'uncommon' });
      expect(ITEMS[k].tier).not.toBe('common');
      expect(k).not.toBe('rune');
      expect(k).not.toBe('lore');
    }
  });

  it('every floor has a torch and night goggles, plus chests and a lore stone in free dead ends', () => {
    for (let n = 1; n <= 6; n++) {
      for (let seed = 1; seed <= 30; seed++) {
        const f = floorFor(n, seed * 7 + n);
        const m = f.maze;
        const taken = new Set<number>();
        const items = placeItems(f, seed, floorSpec(n).items, taken);
        const kinds = items.map((i) => i.kind);
        expect(kinds).toContain('torch');
        expect(kinds).toContain('goggles');
        const chests = placeChests(f, seed, n, taken);
        expect(chests.length).toBeGreaterThan(0);
        const lore = placeLore(f, seed, taken);
        const used = new Set(items.map((i) => i.cell));
        for (const c of [...chests, lore]) {
          if (c < 0) continue;
          expect(openings(m, c % m.w, Math.floor(c / m.w))).toBe(1);
          expect(m.flags[c] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)).toBe(0);
          expect(used.has(c)).toBe(false);
        }
        const from = bfs(m, [f.spawn.y * m.w + f.spawn.x]);
        for (const c of chests) expect(from[c]).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('every item has a name, an icon and a hint; kits only use real items', () => {
    for (const [k, d] of Object.entries(ITEMS)) {
      expect(d.name.length, k).toBeGreaterThan(0);
      expect(d.icon.length, k).toBeGreaterThan(0);
      expect(d.hint.length, k).toBeGreaterThan(0);
      expect(d.stack, k).toBeGreaterThanOrEqual(d.uses);
    }
    for (const kit of Object.values(KITS)) for (const it of kit.items) expect(ITEMS[it.kind as ItemKind]).toBeDefined();
  });
});

describe('light and armor', () => {
  it('the fire stick lights much farther than the torch, and darkness is short', () => {
    expect(VISION.firestick).toBeGreaterThan(VISION.torch * 1.4);
    expect(FIRE_STICK.light).toBe(VISION.firestick);
    expect(VISION.dark).toBeLessThan(VISION.torch / 2);
    // v0.5: the fire stick lights 6 blocks around you; goggles beat the built-in night vision
    expect(FIRE_STICK.light).toBe(6 * CELL);
    expect(VISION.goggles).toBeGreaterThan(VISION.nightEyes);
    expect(VISION.nightEyes).toBeGreaterThan(VISION.torch);
  });

  it('a vest takes 20% off, a raised shield blocks 70% from the front only', () => {
    expect(armorDamage(50, { vest: VEST.points, shield: 0, frontal: true }).taken).toBeCloseTo(40);
    const s = armorDamage(50, { vest: 0, shield: SHIELD.points, frontal: true });
    expect(s.taken).toBeCloseTo(15);
    expect(s.shieldUsed).toBeCloseTo(35);
    expect(armorDamage(50, { vest: 0, shield: SHIELD.points, frontal: false }).taken).toBe(50);
    // a nearly broken shield blocks only what it has left
    expect(armorDamage(50, { vest: 0, shield: 10, frontal: true }).taken).toBeCloseTo(40);
  });
});

describe('monsters and difficulty', () => {
  it('every humanoid monster is bigger than the player', () => {
    for (const m of Object.values(MONSTERS)) if (m.model !== 'spider' && m.model !== 'rabbit') expect(m.scale).toBeGreaterThanOrEqual(1.25);
    expect(MONSTERS.warden.scale).toBeGreaterThan(MONSTERS.knight.scale);
  });

  it('matches the plan table (§2)', () => {
    expect(DIFFICULTY.normal.shift).toBe(1);
    expect(DIFFICULTY.easy.shift).toBe(1.2);
    expect(DIFFICULTY.hardcore.retries).toBe(0);
    expect(DIFFICULTY.hard.crush).toBe('downed');
    expect(DIFFICULTY.hardcore.monsterDamage).toBe(1.5);
  });
});
