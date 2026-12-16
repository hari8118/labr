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
export const PER_LEVEL = { health: 5, stamina: 3, damage: 0.02 } as const;

/**
 * Skills (v0.4, §8.4): points come from levels and are spent at any time on the Hero screen.
 * Each skill has 5 ranks; higher ranks need a higher hero level. Two skills unlock abilities:
 * Agility gives Dash, Invincibility gives Stone Skin.
 */
export type SkillId = 'vitality' | 'stamina' | 'strength' | 'agility' | 'nightsight' | 'invincibility' | 'stealth' | 'survival';

export interface SkillDef {
  name: string;
  icon: string;
  /** One line on what the skill is for. */
  text: string;
  /** What rank `r` (1–5) gives in total. */
  rank(r: number): string;
}

export const MAX_RANK = 5;

export const SKILLS: Record<SkillId, SkillDef> = {
  vitality: {
    name: 'Vitality',
    icon: 'heart',
    text: 'More health. Heal slowly when nothing has hurt you for a while.',
    rank: (r) => `+${r * 12} max health · regenerate ${(r * 0.25).toFixed(2)} health/s out of combat`,
  },
  stamina: {
    name: 'Stamina',
    icon: 'sprint',
    text: 'Run longer and catch your breath faster.',
    rank: (r) => `+${r * 15} max stamina · +${r * 12}% recovery`,
  },
  strength: {
    name: 'Strength',
    icon: 'attack',
    text: 'Hit harder and knock monsters back further. Weapons wear out slower.',
    rank: (r) => `+${r * 10}% melee damage · +${r * 12}% knockback · weapons wear ${r * 8}% slower`,
  },
  agility: {
    name: 'Agility',
    icon: 'dash',
    text: 'Move faster. Unlocks DASH: a quick dodge you cannot be hit during.',
    rank: (r) => `+${r * 3}% speed · Dash every ${dashCooldown(r).toFixed(1)} s`,
  },
  nightsight: {
    name: 'Night Sight',
    icon: 'eye',
    text: 'Your eyes adapt to the dark: see further without light.',
    rank: (r) => `See ${(r * 1.3).toFixed(1)} m further in the dark · +${r * 15}% dim light`,
  },
  invincibility: {
    name: 'Invincibility',
    icon: 'stoneskin',
    text: 'Unlocks STONE SKIN: nothing can hurt you for a few seconds (moving walls still crush). Longer safety after each hit.',
    rank: (r) => `Stone Skin ${stoneSkin(r).duration.toFixed(1)} s, every ${stoneSkin(r).cooldown} s · +${(r * 0.12).toFixed(2)} s safety after a hit`,
  },
  stealth: {
    name: 'Stealth',
    icon: 'crouch',
    text: 'Move quietly. Hit unaware monsters from behind for a BACKSTAB.',
    rank: (r) => `Noise −${r * 10}% · backstab ×${(2 + r * 0.3).toFixed(1)} damage`,
  },
  survival: {
    name: 'Survival',
    icon: 'medkit',
    text: 'Get more out of every heal, torch and fallen monster.',
    rank: (r) => `Heals +${r * 15}% · torches burn ${r * 12}% longer · +${r * 12}% item drops`,
  },
};

export const SKILL_ORDER: SkillId[] = ['vitality', 'stamina', 'strength', 'agility', 'nightsight', 'invincibility', 'stealth', 'survival'];

export function dashCooldown(rank: number): number {
  return Math.max(3, 7 - (rank - 1) * 0.9);
}

export function stoneSkin(rank: number): { duration: number; cooldown: number } {
  return { duration: 3 + (rank - 1) * 0.5, cooldown: 80 - (rank - 1) * 8 };
}

/** The hero level needed for rank `r` of any skill. */
export function rankLevel(r: number): number {
  // v0.6: gentler, so points won from kills can be spent early
  return r <= 2 ? 1 : (r - 2) * 2 + 1;
}

/** Legacy perks (v0.3), refunded as skill points when an old save loads. */
export type PerkId = 'tough' | 'lungs' | 'brute' | 'swift' | 'torchbearer' | 'quiet' | 'medic' | 'thick' | 'nighteyes' | 'scavenger';

export interface HeroState {
  level: number;
  xp: number;
  /** Skill points not spent yet. */
  points: number;
  skills: Partial<Record<SkillId, number>>;
  /** Kill shards toward the next skill point from fighting (v0.6). */
  shards?: number;
  /** Only in saves from v0.3. */
  perks?: Partial<Record<PerkId, number>>;
}

export function newHero(): HeroState {
  // one point to start with, so the Hero screen is useful from the first minute
  return { level: 1, xp: 0, points: 1, skills: {} };
}

/** Bring an older save up to date (v0.3 perks become skill points). */
export function migrateHero(h: Partial<HeroState> | undefined): HeroState {
  if (!h || typeof h.level !== 'number') return newHero();
  const out: HeroState = { level: h.level, xp: h.xp ?? 0, points: h.points ?? 0, skills: { ...(h.skills ?? {}) }, shards: h.shards ?? 0 };
  if (h.perks) out.points += Object.values(h.perks).reduce((a, b) => a + (b ?? 0), 0);
  return out;
}

/**
 * Skill points from kills (v0.6 play-test request): every kill gives shards (more for Big,
 * Giant and elite monsters and the Warden); every KILL_SHARDS shards make a skill point.
 */
export const KILL_SHARDS = 10;

export function killShards(kind: MonsterKind, size: number, elite: boolean): number {
  if (kind === 'warden') return KILL_SHARDS * 2;
  const big = size >= 1.75 ? 4 : size >= 1.2 ? 2 : 1;
  return big + (elite ? 4 : 0) + (kind === 'rabbit' ? 0 : 1);
}

/** Add kill shards; returns how many skill points they made. */
export function addShards(h: HeroState, n: number): number {
  const total = (h.shards ?? 0) + n;
  const pts = Math.floor(total / KILL_SHARDS);
  h.shards = total - pts * KILL_SHARDS;
  h.points += pts;
  return pts;
}

/** Points a level gives: one, plus a bonus point every 5th level. */
export function levelPoints(level: number): number {
  return level % 5 === 0 ? 2 : 1;
}

/** Add experience; returns how many levels were gained. */
export function gainXp(h: HeroState, amount: number): number {
  h.xp += amount;
  let ups = 0;
  while (h.xp >= xpToNext(h.level)) {
    h.xp -= xpToNext(h.level);
    h.level++;
    h.points += levelPoints(h.level);
    ups++;
  }
  return ups;
}

export function skillRank(h: HeroState, id: SkillId): number {
  return h.skills[id] ?? 0;
}

/** Why a skill cannot be raised right now, or null if it can. */
export function raiseBlock(h: HeroState, id: SkillId): string | null {
  const r = skillRank(h, id);
  if (r >= MAX_RANK) return 'Mastered';
  if (h.level < rankLevel(r + 1)) return `Needs level ${rankLevel(r + 1)}`;
  if (h.points <= 0) return 'No points';
  return null;
}

export function raiseSkill(h: HeroState, id: SkillId): boolean {
  if (raiseBlock(h, id)) return false;
  h.skills[id] = skillRank(h, id) + 1;
  h.points--;
  return true;
}

/** Take every point back (the Rest Chamber's shrine offers this). */
export function resetSkills(h: HeroState): number {
  const back = Object.values(h.skills).reduce((a, b) => a + (b ?? 0), 0);
  h.skills = {};
  h.points += back;
  return back;
}

/** Your stats from level and skills. */
export function heroStats(h: HeroState) {
  const r = (id: SkillId) => skillRank(h, id);
  const lv = h.level - 1;
  return {
    maxHealth: 100 + lv * PER_LEVEL.health + r('vitality') * 12,
    regen: r('vitality') * 0.25,
    maxStamina: 100 + lv * PER_LEVEL.stamina + r('stamina') * 15,
    staminaRegen: 1 + r('stamina') * 0.12,
    damage: 1 + lv * PER_LEVEL.damage + r('strength') * 0.1,
    knockback: 1 + r('strength') * 0.12,
    wear: 1 - r('strength') * 0.08,
    speed: 1 + r('agility') * 0.03,
    dash: r('agility') > 0 ? dashCooldown(r('agility')) : 0,
    vision: r('nightsight') * 1.3,
    ambient: 1 + r('nightsight') * 0.15,
    stoneSkin: r('invincibility') > 0 ? stoneSkin(r('invincibility')) : null,
    hitGrace: r('invincibility') * 0.12,
    noise: 1 - r('stealth') * 0.1,
    backstab: 2 + r('stealth') * 0.3,
    heal: 1 + r('survival') * 0.15,
    torch: 1 + r('survival') * 0.12,
    drops: 1 + r('survival') * 0.12,
    taken: 1,
  };
}
