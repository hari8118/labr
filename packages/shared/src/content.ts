/**
 * Data-driven content (GAME_DESIGN.md §19.7): floors, items, weapons and monsters.
 * Shared by the client and (later) the co-op server.
 */

export interface FloorSpec {
  w: number;
  h: number;
  braid: number;
  /**
   * Max steps from any cell to a sigil (§4.4). 16 steps = 64 m, about 18 s of walking,
   * well inside the 30 s warning. Sigils are sparse (about one per 65 cells).
   */
  maxSigilDist: number;
  /** Seconds between Shifts (Normal). */
  shiftSeconds: number;
  /** Monsters alive at once (solo). */
  mobCap: number;
  /** Monsters at the start of the floor. */
  startMobs: number;
  /** Loose items at the start (runes not included). */
  items: number;
}

/** Floors 1–6 are the Stone Catacombs for now; the other worlds come in a later phase. */
export const FLOORS: readonly FloorSpec[] = [
  { w: 17, h: 17, braid: 0.2, maxSigilDist: 16, shiftSeconds: 300, mobCap: 6, startMobs: 3, items: 14 },
  { w: 21, h: 21, braid: 0.18, maxSigilDist: 16, shiftSeconds: 300, mobCap: 8, startMobs: 4, items: 18 },
  { w: 23, h: 23, braid: 0.15, maxSigilDist: 17, shiftSeconds: 270, mobCap: 10, startMobs: 5, items: 20 },
  { w: 25, h: 25, braid: 0.14, maxSigilDist: 17, shiftSeconds: 270, mobCap: 12, startMobs: 6, items: 22 },
  { w: 27, h: 27, braid: 0.12, maxSigilDist: 18, shiftSeconds: 240, mobCap: 14, startMobs: 7, items: 24 },
  { w: 29, h: 29, braid: 0.1, maxSigilDist: 18, shiftSeconds: 240, mobCap: 16, startMobs: 8, items: 26 },
];

export function floorSpec(n: number): FloorSpec {
  return FLOORS[Math.max(0, Math.min(FLOORS.length - 1, n - 1))];
}

/** The very first game shifts at 3:00 so new players meet the core mechanic quickly (§14.5). */
export const FIRST_SHIFT_SECONDS = 180;
/** Once all three runes are placed, the next Shift comes within this many seconds. */
export const RUNES_DONE_SHIFT_SECONDS = 40;

// ---------- the Shift (§5.1) ----------
export const SHIFT = {
  rumbleAt: 60,
  bellAt: 30,
  fastAt: 10,
  /** Old walls sink during [0, sinkEnd]. */
  sinkEnd: 1.0,
  /** Crush pillars slam up at this time. */
  crushAt: 1.0,
  damageAt: 1.2,
  /** New walls rise during [sinkEnd, riseEnd]. */
  riseEnd: 3.0,
  /** Off a sigil when the walls move: this fraction of max health (§2, Normal: 60%). */
  crushFraction: 0.6,
  /** Sigils heal up to this fraction of max health, at healPerSecond. */
  sigilHealCap: 0.5,
  sigilHealPerSecond: 1,
  /** At each Shift this share of the items lying around moves somewhere else (§9.7). */
  itemMoveFraction: 0.3,
  /** During the warning, monsters converge on a player standing on a sigil (§5.4): every N s, from this far. */
  campCallEvery: 2,
  campCallRadius: 48,
} as const;

// ---------- items (§9) ----------
export type ItemKind = 'rune' | 'bat' | 'sword' | 'firestick' | 'grenade' | 'medkit' | 'herbs' | 'torch';
export type WeaponKind = 'fists' | 'bat' | 'sword' | 'firestick';

export interface ItemDef {
  name: string;
  /** weapon: goes to the main hand. pack: takes a backpack slot. fuel: refills the torch at once. */
  slot: 'weapon' | 'pack' | 'fuel';
  stack: number;
  /** Spawn weight (0 = never spawns loose). */
  weight: number;
  icon: string;
}

export const ITEMS: Record<ItemKind, ItemDef> = {
  rune: { name: 'Rune Stone', slot: 'pack', stack: 1, weight: 0, icon: '◆' },
  bat: { name: 'Baseball Bat', slot: 'weapon', stack: 1, weight: 4, icon: '🏏' },
  sword: { name: 'Sword', slot: 'weapon', stack: 1, weight: 1.5, icon: '🗡' },
  firestick: { name: 'Fire Stick', slot: 'weapon', stack: 1, weight: 2.5, icon: '🔥' },
  grenade: { name: 'Grenade', slot: 'pack', stack: 3, weight: 2.5, icon: '💣' },
  medkit: { name: 'Medkit', slot: 'pack', stack: 2, weight: 3, icon: '✚' },
  herbs: { name: 'Herbs', slot: 'pack', stack: 3, weight: 2.5, icon: '🌿' },
  torch: { name: 'Torch', slot: 'fuel', stack: 1, weight: 4.5, icon: '🕯' },
};

/** Elites always drop one of these (Uncommon or better, §11.2). */
export const ELITE_LOOT: readonly ItemKind[] = ['sword', 'grenade', 'medkit'];

export type DamageType = 'blunt' | 'slash' | 'fire' | 'explosive';

/** How heavy a carried item is: medium −10%, heavy −20% stamina regeneration (§8.1). */
export type Heft = 'none' | 'light' | 'medium' | 'heavy';
export const HEFT_REGEN: Record<Heft, number> = { none: 1, light: 1, medium: 0.9, heavy: 0.8 };

export interface WeaponDef {
  name: string;
  heft: Heft;
  damage: number;
  /** Swings per second. */
  rate: number;
  reach: number;
  /** Full arc in degrees. */
  arc: number;
  stamina: number;
  maxTargets: number;
  knockback: number;
  type: DamageType;
  durability: number;
  burn?: { dps: number; seconds: number };
}

/** §9.2 Melee weapons. */
export const WEAPONS: Record<WeaponKind, WeaponDef> = {
  fists: { name: 'Fists', heft: 'none', damage: 5, rate: 2.0, reach: 1.4, arc: 70, stamina: 4, maxTargets: 1, knockback: 0.3, type: 'blunt', durability: Infinity },
  bat: { name: 'Baseball Bat', heft: 'medium', damage: 15, rate: 1.6, reach: 2.0, arc: 90, stamina: 8, maxTargets: 2, knockback: 1.5, type: 'blunt', durability: 40 },
  sword: { name: 'Sword', heft: 'heavy', damage: 28, rate: 1.0, reach: 2.4, arc: 100, stamina: 12, maxTargets: 3, knockback: 0.6, type: 'slash', durability: 60 },
  firestick: {
    name: 'Fire Stick',
    heft: 'light',
    damage: 10,
    rate: 1.4,
    reach: 1.8,
    arc: 80,
    stamina: 6,
    maxTargets: 1,
    knockback: 0.5,
    type: 'fire',
    durability: 25,
    burn: { dps: 4, seconds: 3 },
  },
};

/** Hold Attack this long for a heavy attack (§9.2): ×1.8 damage, ×2 stamina, extra knockback. */
export const HEAVY_ATTACK = { holdSeconds: 0.6, damage: 1.8, stamina: 2, knockback: 1.6, slower: 1.3 } as const;

/**
 * §9.3. breachRadius: a blast this close to an interior wall's surface breaks it until the next Shift.
 */
export const GRENADE = { fuse: 2.5, damage: 80, minDamage: 20, radius: 3.5, throwSpeed: 11, breachRadius: 1.0 } as const;
/** Throws (§10): a 10° aim-assist cone toward monsters within range. */
export const THROW = { aimAssistDeg: 10, aimAssistRange: 16 } as const;
/** Fire Stick (§9.2): a 5 m light in the hand; thrown once it leaves a burning pool for 5 s. */
export const FIRE_STICK = { light: 5, pool: { radius: 1.7, seconds: 5, light: 6 } } as const;
/** Healing over time (§9.6): Medkit +60 over 2 s, Herbs +20 over 5 s. */
export const HEALS = { medkit: { amount: 60, seconds: 2 }, herbs: { amount: 20, seconds: 5 } } as const;
export const MEDKIT_HEAL = HEALS.medkit.amount;
export const HERBS_HEAL = HEALS.herbs.amount;
/** Seconds of light in a full torch (§9.4). */
export const TORCH_BURN = 180;
/** Solo Second Wind (§8.3): once per floor, at 0 HP you are downed this long and can heal yourself back up. */
export const SECOND_WIND = { downedSeconds: 10, invulnerable: 2 } as const;

// ---------- player (§8) ----------
export const PLAYER = {
  health: 100,
  /** Below this stamina fraction, walking slows down (the "heavy legs" effect). */
  tiredBelow: 0.3,
  /** Walking speed multiplier at 0 stamina. */
  tiredSpeed: 0.6,
  /** Once empty, sprint stays locked until stamina is back to this value. */
  recoverAt: 35,
  /** Monsters see you from this far with a lit torch / in darkness (§8.2). */
  seenLit: 20,
  seenDark: 8,
  /** Noise radius in meters, measured along paths. */
  noiseWalk: 6,
  noiseSprint: 16,
  noiseMelee: 10,
  noiseHeavy: 12,
  noiseGrenade: 40,
  /** Carrying Rune Stones makes every noise this much louder (§8.2). */
  noiseRunes: 2,
} as const;

/** §11.4 and §19.6: far, unseen monsters are recycled; distant ones think less often. */
export const MONSTER_RULES = { recycleSteps: 20, recycleAfter: 30, farRange: 30, farThink: 1.0, think: 0.2 } as const;

// ---------- monsters (§11) ----------
export type MonsterKind = 'crawler' | 'stalker' | 'knight';

export interface MonsterDef {
  name: string;
  model: 'skel_minion' | 'skel_rogue' | 'skel_warrior';
  health: number;
  wanderSpeed: number;
  chaseSpeed: number;
  damage: number;
  reach: number;
  /** Seconds from the start of the swing to the hit. */
  windup: number;
  cooldown: number;
  /** Damage multipliers by type (skeletons: blunt and fire break them, §10). */
  weak: Partial<Record<DamageType, number>>;
  /** Fraction of crush damage taken in a Shift. */
  crush: number;
  scale: number;
  radius: number;
  /** Not pushed by hits. */
  heavy: boolean;
  /** Eye glow colour. */
  eyes: number;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  crawler: {
    name: 'Bone Crawler',
    model: 'skel_minion',
    health: 30,
    wanderSpeed: 1.3,
    chaseSpeed: 4.4,
    damage: 8,
    reach: 1.7,
    windup: 0.42,
    cooldown: 1.2,
    weak: { blunt: 1.5, slash: 0.75, fire: 1.5, explosive: 1.5 },
    crush: 1,
    scale: 1,
    radius: 0.38,
    heavy: false,
    eyes: 0xff5a2a,
  },
  stalker: {
    name: 'Grave Stalker',
    model: 'skel_rogue',
    health: 45,
    wanderSpeed: 1.5,
    chaseSpeed: 4.9,
    damage: 11,
    reach: 1.8,
    windup: 0.38,
    cooldown: 1.0,
    weak: { blunt: 1.5, slash: 0.75, fire: 1.5, explosive: 1.5 },
    crush: 1,
    scale: 1.04,
    radius: 0.38,
    heavy: false,
    eyes: 0x9b6bff,
  },
  knight: {
    name: 'Bone Knight',
    model: 'skel_warrior',
    health: 140,
    wanderSpeed: 1.1,
    chaseSpeed: 2.7,
    damage: 24,
    reach: 2.1,
    windup: 0.7,
    cooldown: 1.8,
    weak: { blunt: 1.5, slash: 0.6, fire: 1.2, explosive: 2 },
    crush: 0.5,
    scale: 1.22,
    radius: 0.5,
    heavy: true,
    eyes: 0xff2020,
  },
};
