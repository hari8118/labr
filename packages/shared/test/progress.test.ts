import { describe, expect, it } from 'vitest';
import {
  addShards,
  killShards,
  gainXp,
  heroStats,
  ITEMS,
  killXp,
  MONSTERS,
  MAX_RANK,
  migrateHero,
  newHero,
  raiseBlock,
  raiseSkill,
  resetSkills,
  SKILL_ORDER,
  SKILLS,
  skillRank,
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

describe('hero levels and skills', () => {
  it('starts with one point, levels up and earns points (a bonus every 5th level)', () => {
    const h = newHero();
    expect(h.points).toBe(1);
    const ups = gainXp(h, xpToNext(1) + xpToNext(2) + 5);
    expect(ups).toBe(2);
    expect(h.level).toBe(3);
    expect(h.points).toBe(3);
    expect(h.xp).toBe(5);
    let need = 0;
    for (let l = 3; l < 5; l++) need += xpToNext(l);
    gainXp(h, need - 5);
    expect(h.level).toBe(5);
    expect(h.points).toBe(3 + 1 + 2);
  });

  it('ranks need points and hero level, up to 5', () => {
    const h = newHero();
    expect(raiseSkill(h, 'agility')).toBe(true);
    expect(skillRank(h, 'agility')).toBe(1);
    h.points = 2;
    expect(raiseSkill(h, 'agility')).toBe(true);
    expect(raiseBlock(h, 'agility')).toMatch(/level/);
    h.level = 20;
    h.points = 10;
    for (let i = 0; i < 6; i++) raiseSkill(h, 'agility');
    expect(skillRank(h, 'agility')).toBe(MAX_RANK);
    expect(raiseBlock(h, 'agility')).toBe('Mastered');
    expect(h.points).toBe(7);
    expect(resetSkills(h)).toBe(5);
    expect(h.points).toBe(12);
  });

  it('kills give shards that turn into skill points', () => {
    const h = newHero();
    const start = h.points;
    let got = 0;
    for (let i = 0; i < 5; i++) got += addShards(h, killShards('crawler', 1, false));
    expect(got).toBe(1);
    expect(h.points).toBe(start + 1);
    expect(killShards('knight', 2.2, true)).toBeGreaterThan(killShards('crawler', 1, false) * 3);
  });

  it('skills make the hero stronger and unlock Dash and Stone Skin', () => {
    const base = heroStats(newHero());
    expect(base.dash).toBe(0);
    expect(base.stoneSkin).toBeNull();
    const h = newHero();
    h.level = 10;
    for (const id of SKILL_ORDER) h.skills[id] = 3;
    const s = heroStats(h);
    expect(s.maxHealth).toBeGreaterThan(base.maxHealth + 30);
    expect(s.maxStamina).toBeGreaterThan(base.maxStamina + 40);
    expect(s.damage).toBeGreaterThan(base.damage);
    expect(s.vision).toBeGreaterThan(3);
    expect(s.dash).toBeGreaterThan(0);
    expect(s.stoneSkin!.duration).toBeGreaterThan(3);
    expect(s.noise).toBeLessThan(1);
    expect(s.backstab).toBeGreaterThan(base.backstab);
    for (const id of SKILL_ORDER) expect(SKILLS[id].rank(3).length).toBeGreaterThan(5);
  });

  it('turns v0.3 perks into skill points', () => {
    const h = migrateHero({ level: 4, xp: 10, points: 1, perks: { tough: 2, quiet: 1 } } as never);
    expect(h.points).toBe(4);
    expect(h.skills).toEqual({});
    expect(migrateHero(undefined).level).toBe(1);
  });

  it('bigger and elite monsters are worth more XP', () => {
    expect(killXp('knight', 2.5, false)).toBeGreaterThan(killXp('knight', 1, false));
    expect(killXp('knight', 1, true)).toBeGreaterThan(killXp('knight', 1, false));
  });
});
