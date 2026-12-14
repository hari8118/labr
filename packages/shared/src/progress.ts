import type { MonsterKind } from './content';

/**
 * Character growth within a run (§8.4): experience from fights, runes and floors raises your
 * level. Each level makes you a little tougher by itself and gives a perk point, spent on a
 * perk in the Rest Chamber between floors.
 */
export const XP = {
  kill: {
    crawler: 10,
    stalker: 15,
    knight: 35,
    warden: 250,
    spider: 12,
    witch: 28,
    mummy: 28,
    brute: 40,
    archer: 16,
    rabbit: 4,
  } as Record<MonsterKind, number>,
  runeFound: 30,
  runesPlaced: 25,
  floor: 120,
  chest: 12,
  shift: 20,
} as const;

/** Experience needed to go from `level` to the next. */
export function xpToNext(level: number): number {
  return 90 + (level - 1) * 55;
}

/** Bonus a giant gives: bigger monsters are worth more. */
export function killXp(kind: MonsterKind, size: number, elite: boolean): number {
  return Math.round(XP.kill[kind] * Math.max(1, size) ** 1.3 * (elite ? 2 : 1));
}

/** What every level gives by itself. */
export const PER_LEVEL = { health: 6, stamina: 4, damage: 0.03 } as const;

export type PerkId = 'tough' | 'lungs' | 'brute' | 'swift' | 'torchbearer' | 'quiet' | 'medic' | 'thick' | 'nighteyes' | 'scavenger';

export interface PerkDef {
  name: string;
  text: string;
  /** How many times it can be taken. */
  max: number;
  icon: string;
}

export const PERKS: Record<PerkId, PerkDef> = {
  tough: { name: 'Tough', text: '+20 max health', max: 3, icon: 'heart' },
  lungs: { name: 'Iron Lungs', text: '+25 max stamina', max: 3, icon: 'sprint' },
  brute: { name: 'Heavy Hands', text: '+12% melee damage', max: 3, icon: 'attack' },
  swift: { name: 'Swift', text: '+6% speed', max: 2, icon: 'sprint' },
  torchbearer: { name: 'Torchbearer', text: 'Torches burn 35% longer', max: 2, icon: 'torch' },
  quiet: { name: 'Light Step', text: 'Your noise carries 25% less far', max: 2, icon: 'crouch' },
  medic: { name: 'Field Medic', text: 'Medkits and herbs heal 35% more', max: 2, icon: 'medkit' },
  thick: { name: 'Thick Skin', text: 'Take 8% less damage', max: 3, icon: 'shield' },
  nighteyes: { name: 'Night Eyes', text: 'See 1.5 m further in the dark', max: 2, icon: 'goggles' },
  scavenger: { name: 'Scavenger', text: 'Fallen monsters drop items twice as often', max: 1, icon: 'satchel' },
};

export interface HeroState {
  level: number;
  xp: number;
  /** Perk points not spent yet. */
  points: number;
  perks: Partial<Record<PerkId, number>>;
}

export function newHero(): HeroState {
  return { level: 1, xp: 0, points: 0, perks: {} };
}

/** Add experience; returns how many levels were gained. */
export function gainXp(h: HeroState, amount: number): number {
  h.xp += amount;
  let ups = 0;
  while (h.xp >= xpToNext(h.level)) {
    h.xp -= xpToNext(h.level);
    h.level++;
    h.points++;
    ups++;
  }
  return ups;
}

/** Three perks to choose from (only ones not maxed out). `r` gives random numbers in [0, 1). */
export function perkChoices(h: HeroState, r: () => number, n = 3): PerkId[] {
  const open = (Object.keys(PERKS) as PerkId[]).filter((p) => (h.perks[p] ?? 0) < PERKS[p].max);
  const out: PerkId[] = [];
  while (out.length < n && open.length) out.push(open.splice(Math.floor(r() * open.length), 1)[0]);
  return out;
}

/** Your stats from level and perks. */
export function heroStats(h: HeroState) {
  const p = (id: PerkId) => h.perks[id] ?? 0;
  const lv = h.level - 1;
  return {
    maxHealth: 100 + lv * PER_LEVEL.health + p('tough') * 20,
    maxStamina: 100 + lv * PER_LEVEL.stamina + p('lungs') * 25,
    damage: 1 + lv * PER_LEVEL.damage + p('brute') * 0.12,
    speed: 1 + p('swift') * 0.06,
    torch: 1 + p('torchbearer') * 0.35,
    noise: 1 - p('quiet') * 0.25,
    heal: 1 + p('medic') * 0.35,
    taken: 1 - p('thick') * 0.08,
    vision: p('nighteyes') * 1.5,
    drops: p('scavenger') ? 2 : 1,
  };
}
