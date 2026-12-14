import { describe, expect, it } from 'vitest';
import {
  gainXp,
  heroStats,
  ITEMS,
  killXp,
  MONSTERS,
  newHero,
  perkChoices,
  PERKS,
  pickMob,
  rollMonsterSize,
  sizeStats,
  WORLD_ORDER,
  WORLDS,
  worldOf,
  xpToNext,
  type MonsterKind,
} from '../src';

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe('worlds', () => {
  it('six worlds, one per floor, then they repeat', () => {
    expect(WORLD_ORDER.length).toBe(6);
    expect(new Set(WORLD_ORDER.map((_, i) => worldOf(i + 1).id)).size).toBe(6);
    expect(worldOf(7).id).toBe(worldOf(1).id);
  });

  it('every world names real monsters and items', () => {
    for (const w of Object.values(WORLDS)) {
      for (const k of Object.keys(w.mobs)) expect(MONSTERS[k as MonsterKind]).toBeDefined();
      expect(MONSTERS[w.shiftMob]).toBeDefined();
      expect(MONSTERS[w.guard]).toBeDefined();
      for (const k of Object.keys(w.items)) expect(ITEMS[k as keyof typeof ITEMS]).toBeDefined();
    }
  });

  it('every floor spawns a mix of monsters, never the Warden', () => {
    const r = rng(7);
    for (let f = 1; f <= 6; f++) {
      const seen = new Set<string>();
      for (let i = 0; i < 400; i++) seen.add(pickMob(f, r()));
      expect(seen.has('warden')).toBe(false);
      expect(seen.size).toBeGreaterThanOrEqual(3);
    }
  });

  it('all six new monster kinds appear somewhere in the six worlds', () => {
    const r = rng(3);
    const seen = new Set<string>();
    for (let f = 1; f <= 6; f++) for (let i = 0; i < 400; i++) seen.add(pickMob(f, r()));
    for (const k of ['spider', 'witch', 'mummy', 'brute', 'archer', 'rabbit']) expect(seen.has(k)).toBe(true);
  });
});

describe('monster sizes', () => {
  it('stays between 1 and the kind’s maximum (at most 2.5×)', () => {
    const r = rng(11);
    let giants = 0;
    for (const kind of Object.keys(MONSTERS) as MonsterKind[]) {
      expect(MONSTERS[kind].maxSize).toBeLessThanOrEqual(2.5);
      for (let i = 0; i < 300; i++) {
        const s = rollMonsterSize(kind, r(), r());
        expect(s).toBeGreaterThanOrEqual(1);
        expect(s).toBeLessThanOrEqual(MONSTERS[kind].maxSize);
        if (s >= 1.7) giants++;
      }
    }
    expect(giants).toBeGreaterThan(0);
    expect(rollMonsterSize('warden', 0.99, 0.99)).toBe(1);
  });

  it('bigger is tougher and harder-hitting, but slower', () => {
    const a = sizeStats(1);
    const b = sizeStats(2.5);
    expect(b.health).toBeGreaterThan(a.health * 3);
    expect(b.damage).toBeGreaterThan(a.damage);
    expect(b.speed).toBeLessThan(a.speed);
    expect(b.heavy).toBe(true);
    expect(a.heavy).toBe(false);
  });

  it('every monster has a power and a weakness', () => {
    for (const m of Object.values(MONSTERS)) {
      expect(m.power.length).toBeGreaterThan(3);
      expect(m.weakness.length).toBeGreaterThan(3);
    }
  });
});

describe('hero levels and perks', () => {
  it('levels up and earns perk points', () => {
    const h = newHero();
    expect(h.level).toBe(1);
    const ups = gainXp(h, xpToNext(1) + xpToNext(2) + 5);
    expect(ups).toBe(2);
    expect(h.level).toBe(3);
    expect(h.points).toBe(2);
    expect(h.xp).toBe(5);
  });

  it('levels and perks make the hero stronger', () => {
    const base = heroStats(newHero());
    const h = newHero();
    gainXp(h, 2000);
    h.perks.tough = 2;
    h.perks.thick = 1;
    const s = heroStats(h);
    expect(s.maxHealth).toBeGreaterThan(base.maxHealth + 40);
    expect(s.maxStamina).toBeGreaterThan(base.maxStamina);
    expect(s.damage).toBeGreaterThan(base.damage);
    expect(s.taken).toBeLessThan(1);
  });

  it('offers distinct perks that are not maxed out', () => {
    const h = newHero();
    h.points = 1;
    h.perks.scavenger = PERKS.scavenger.max;
    const r = rng(5);
    for (let i = 0; i < 50; i++) {
      const c = perkChoices(h, r);
      expect(c.length).toBe(3);
      expect(new Set(c).size).toBe(3);
      expect(c).not.toContain('scavenger');
    }
  });

  it('bigger and elite monsters are worth more XP', () => {
    expect(killXp('knight', 2.5, false)).toBeGreaterThan(killXp('knight', 1, false));
    expect(killXp('knight', 1, true)).toBeGreaterThan(killXp('knight', 1, false));
  });
});
