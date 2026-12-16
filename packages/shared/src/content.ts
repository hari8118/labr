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
export type ItemKind =
  | 'rune'
  | 'bat'
  | 'sword'
  | 'firestick'
  | 'grenade'
  | 'flare'
  | 'medkit'
  | 'herbs'
  | 'torch'
  | 'flint'
  | 'goggles'
  | 'chalk'
  | 'compass'
  | 'mapscroll'
  | 'satchel'
  | 'vest'
  | 'shield'
  | 'phoenix'
  | 'lore';
export type WeaponKind = 'fists' | 'bat' | 'sword' | 'firestick';
/** §9.7 spawn tiers: Common 60% / Uncommon 30% / Rare 10%. */
export type ItemTier = 'common' | 'uncommon' | 'rare';
export const TIER_ODDS: Record<ItemTier, number> = { common: 60, uncommon: 30, rare: 10 };

export interface ItemDef {
  name: string;
  /** weapon: the main hand. pack: a backpack slot. instant: used the moment it is picked up. */
  slot: 'weapon' | 'pack' | 'instant';
  /** Most of one kind in a slot (for items with uses: the most uses). */
  stack: number;
  /** One pickup adds this much to the slot's count (marks for chalk, uses for compass and flint). */
  uses: number;
  tier: ItemTier;
  /** Spawn weight within its tier (0 = never spawns loose). */
  weight: number;
  icon: string;
  /** One line shown when it is picked up. */
  hint: string;
}

export const ITEMS: Record<ItemKind, ItemDef> = {
  rune: { name: 'Rune Stone', slot: 'pack', stack: 1, uses: 1, tier: 'rare', weight: 0, icon: '◆', hint: 'Bring it to the altar' },
  bat: { name: 'Baseball Bat', slot: 'weapon', stack: 1, uses: 1, tier: 'common', weight: 12, icon: '🏏', hint: 'Blunt: breaks skeletons' },
  sword: { name: 'Sword', slot: 'weapon', stack: 1, uses: 1, tier: 'uncommon', weight: 9, icon: '🗡', hint: 'Long reach, heavy' },
  firestick: { name: 'Fire Stick', slot: 'weapon', stack: 1, uses: 1, tier: 'common', weight: 8, icon: '🔥', hint: 'Lights a wide area · burns · can be thrown' },
  grenade: { name: 'Grenade', slot: 'pack', stack: 3, uses: 1, tier: 'uncommon', weight: 8, icon: '💣', hint: 'Hold the throw button to aim' },
  flare: { name: 'Flare', slot: 'pack', stack: 2, uses: 1, tier: 'uncommon', weight: 7, icon: '🎇', hint: 'Throw it: bright red light for 30 s' },
  medkit: { name: 'Medkit', slot: 'pack', stack: 2, uses: 1, tier: 'common', weight: 7, icon: '✚', hint: '+60 health' },
  herbs: { name: 'Herbs', slot: 'pack', stack: 3, uses: 1, tier: 'common', weight: 12, icon: '🌿', hint: '+20 health' },
  torch: { name: 'Spare Torch', slot: 'pack', stack: 3, uses: 1, tier: 'common', weight: 16, icon: '🕯', hint: 'Lights itself when yours burns out · tap to light it now' },
  flint: { name: 'Flint', slot: 'pack', stack: 6, uses: 3, tier: 'uncommon', weight: 5, icon: '✨', hint: 'Tap to relight your torch fully' },
  goggles: { name: 'Night Goggles', slot: 'pack', stack: 1, uses: 1, tier: 'uncommon', weight: 9, icon: '🥽', hint: 'Tap to see in the dark (battery)' },
  chalk: { name: 'Chalk', slot: 'pack', stack: 40, uses: 20, tier: 'common', weight: 6, icon: '🖍', hint: 'Tap to mark a wall (a Shift erases marks)' },
  compass: { name: 'Compass', slot: 'pack', stack: 4, uses: 2, tier: 'uncommon', weight: 5, icon: '🧭', hint: 'Tap: points the way for 20 s' },
  mapscroll: { name: 'Map Scroll', slot: 'pack', stack: 2, uses: 1, tier: 'uncommon', weight: 5, icon: '📜', hint: 'Tap: reveals the map around you' },
  satchel: { name: 'Satchel', slot: 'instant', stack: 1, uses: 1, tier: 'rare', weight: 4, icon: '🎒', hint: '+2 backpack slots for this run' },
  vest: { name: 'Leather Vest', slot: 'instant', stack: 1, uses: 1, tier: 'uncommon', weight: 4, icon: '🧥', hint: 'Armor: −20% damage' },
  shield: { name: 'Wooden Shield', slot: 'pack', stack: 1, uses: 1, tier: 'uncommon', weight: 4, icon: '🛡', hint: 'Tap to raise it (puts the torch away)' },
  phoenix: { name: 'Phoenix Feather', slot: 'pack', stack: 1, uses: 1, tier: 'rare', weight: 3, icon: '🕊', hint: 'Brings you back once when you fall' },
  lore: { name: 'Lore Stone', slot: 'instant', stack: 1, uses: 1, tier: 'rare', weight: 0, icon: '🗿', hint: 'A piece of the story' },
};

/** Items whose slot also tracks a charge: goggle battery (seconds) and shield points (§9.5). */
export const ITEM_CHARGE: Partial<Record<ItemKind, number>> = { goggles: 90, shield: 120 };
export const ELITE_LOOT: readonly ItemKind[] = ['sword', 'grenade', 'medkit', 'goggles', 'vest'];
/** What a fallen skeleton sometimes drops (22%). */
export const DROP_LOOT: readonly ItemKind[] = ['medkit', 'herbs', 'grenade', 'torch', 'flare'];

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
/**
 * Fire Stick (§9.2): a big light in the hand (14 m: the player asked for it to light much farther
 * than the torch); thrown once it leaves a burning pool for 5 s.
 */
/** Fire Stick: lights 6 blocks (24 m) around you (v0.5 play-test request). */
export const FIRE_STICK = { light: 24, pool: { radius: 1.7, seconds: 5, light: 7 } } as const;
/** Flare (§9.3): thrown, burns red for 30 s and lights 10 m around it. */
export const FLARE = { seconds: 30, light: 10 } as const;

/**
 * How far you can see (meters): beyond this the darkness swallows everything. It depends on what
 * lights your way: nothing, a dying torch, a torch, the fire stick, or night goggles.
 */
export const VISION = { dark: 3.5, embers: 4.5, torch: 9, firestick: 24, goggles: 18, nightEyes: 13 } as const;
/**
 * Built-in night vision (v0.5 play-test request): every hero has it. It runs on a charge that
 * drains while it is on and refills while it is off. Goggles see farther and last longer.
 */
export const NIGHT_EYES = { seconds: 60, refill: 0.5, minStart: 8 } as const;
/** Jump (v0.5): clears floor traps (spike and dart plates, fire vents) and low obstacles. */
export const JUMP = { speed: 4.9, gravity: 15, stamina: 8 } as const;

/** Night Goggles: green night vision, the torch is put away while they are on (monsters see you less). */
export const GOGGLES = { battery: 90 } as const;
/** Leather Vest (§9.5): −20% damage until its 150 points are used up. */
export const VEST = { reduce: 0.2, points: 150 } as const;
/** Wooden Shield (§9.5): blocks 70% of damage from the front while not attacking. 120 points. */
export const SHIELD = { block: 0.7, points: 120, arcDeg: 120 } as const;
/** Compass (§9.6): points the way for 20 s. Map Scroll: reveals 10 cells around you. */
export const COMPASS = { seconds: 20 } as const;
export const MAP_SCROLL = { radius: 10 } as const;
/** Phoenix Feather (solo): an automatic revive once, at this much health. */
export const PHOENIX = { health: 50, invulnerable: 3 } as const;
/** Satchel: +2 backpack slots for the rest of the run. */
export const PACK_SLOTS = { base: 3, satchel: 5 } as const;
/** Cache Nook chests (§4.3): opening takes 2 s and makes noise; 2 items of Uncommon tier or better. */
export const CHEST = { openSeconds: 2, noise: 14, items: 2 } as const;
/** Healing over time (§9.6): Medkit +60 over 2 s, Herbs +20 over 5 s. */
export const HEALS = { medkit: { amount: 60, seconds: 2 }, herbs: { amount: 20, seconds: 5 } } as const;
export const MEDKIT_HEAL = HEALS.medkit.amount;
export const HERBS_HEAL = HEALS.herbs.amount;
/** Seconds of light in a full torch (§9.4). */
export const TORCH_BURN = 360;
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
  /** Crouching: footsteps carry 1 m and monsters spot you at 70% of the range (§8.2). */
  noiseCrouch: 1,
  crouchSeen: 0.7,
} as const;

/** §11.4 and §19.6: far, unseen monsters are recycled; distant ones think less often. */
export const MONSTER_RULES = { recycleSteps: 20, recycleAfter: 30, farRange: 30, farThink: 1.0, think: 0.2 } as const;

// ---------- monsters (§11) ----------
export type MonsterKind = 'crawler' | 'stalker' | 'knight' | 'warden' | 'spider' | 'witch' | 'mummy' | 'brute' | 'archer' | 'rabbit';

/** A monster's ranged attack: it stops, aims for `aim` seconds (a visible warning), then fires. */
export interface RangedDef {
  projectile: 'bolt' | 'curse' | 'web';
  /** Shoots from this far (meters) when it can see you. */
  min: number;
  max: number;
  aim: number;
  speed: number;
  damage: number;
  cooldown: number;
  /** Extra effect on a hit: slow (web) or drain (stamina, the witch's curse). */
  effect?: 'slow' | 'drain';
}

export interface MonsterDef {
  name: string;
  model: 'skel_minion' | 'skel_rogue' | 'skel_warrior' | 'mage' | 'barbarian' | 'rogue' | 'spider' | 'rabbit';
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
  /** Backs away from fire (a held fire stick, fire pools, flares) for a few seconds (§11.2 flee). */
  fearsFire?: boolean;
  /** Body tint (the Warden is pale stone). */
  tint?: number;
  ranged?: RangedDef;
  /** A hit also slows you (the mummy's grab, the spider's bite): factor and seconds. */
  grab?: { slow: number; seconds: number };
  /** Below this share of health it runs away for a while (0 = never). */
  fleeBelow?: number;
  /** Largest random size (×, §11.5); the game also keeps the monster under the ceiling. */
  maxSize: number;
  /** One line each for the bestiary and tips. */
  power: string;
  weakness: string;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  crawler: {
    name: 'Bone Crawler',
    model: 'skel_minion',
    health: 30,
    wanderSpeed: 1.3,
    chaseSpeed: 4.4,
    damage: 8,
    reach: 2.0,
    windup: 0.42,
    cooldown: 1.2,
    weak: { blunt: 1.5, slash: 0.75, fire: 1.5, explosive: 1.5 },
    crush: 1,
    scale: 1.32,
    radius: 0.46,
    heavy: false,
    eyes: 0xff5a2a,
    fleeBelow: 0,
    maxSize: 2.5,
    power: 'Fast, comes in numbers',
    weakness: 'Brittle: blunt weapons and fire break it',
  },
  stalker: {
    name: 'Grave Stalker',
    model: 'skel_rogue',
    health: 45,
    wanderSpeed: 1.5,
    chaseSpeed: 4.9,
    damage: 11,
    reach: 2.1,
    windup: 0.38,
    cooldown: 1.0,
    weak: { blunt: 1.5, slash: 0.75, fire: 1.5, explosive: 1.5 },
    crush: 1,
    scale: 1.42,
    radius: 0.48,
    heavy: false,
    eyes: 0x9b6bff,
    fearsFire: true,
    fleeBelow: 0.2,
    maxSize: 2.5,
    power: 'The fastest skeleton, hunts from the dark',
    weakness: 'Fears fire, runs when badly hurt',
  },
  knight: {
    name: 'Bone Knight',
    model: 'skel_warrior',
    health: 140,
    wanderSpeed: 1.1,
    chaseSpeed: 2.7,
    damage: 24,
    reach: 2.6,
    windup: 0.7,
    cooldown: 1.8,
    weak: { blunt: 1.5, slash: 0.6, fire: 1.2, explosive: 2 },
    crush: 0.5,
    scale: 1.75,
    radius: 0.66,
    heavy: true,
    eyes: 0xff2020,
    maxSize: 2.5,
    power: 'Armored, hits very hard, steps out of the walls at a Shift',
    weakness: 'Slow, and its long swing can be dodged; grenades',
  },
  /**
   * The Warden (§11.3): a huge stone-pale knight that hunts by sound. On Floors 3–5 it cannot die:
   * at 0 HP it is stunned for 15 s, then retreats. On Floor 6 it guards the stairway and can be killed.
   */
  warden: {
    name: 'The Warden',
    model: 'skel_warrior',
    health: 1200,
    wanderSpeed: 2.2,
    chaseSpeed: 3.0,
    damage: 45,
    reach: 3.0,
    windup: 0.75,
    cooldown: 2.2,
    weak: { blunt: 1, slash: 0.8, fire: 1, explosive: 1.5 },
    crush: 0,
    scale: 2.5,
    radius: 0.9,
    heavy: true,
    eyes: 0xff1a1a,
    tint: 0xb8b4ac,
    maxSize: 1,
    power: 'Hunts by sound, charges, cannot die before Floor 6',
    weakness: 'Grenades stun it, fire makes it back off, walls stop its charge',
  },
  spider: {
    name: 'Cave Spider',
    model: 'spider',
    health: 26,
    wanderSpeed: 1.6,
    chaseSpeed: 5.6,
    damage: 7,
    reach: 1.6,
    windup: 0.3,
    cooldown: 1.0,
    weak: { blunt: 1.3, slash: 1.2, fire: 2.2, explosive: 1.5 },
    crush: 1,
    scale: 1,
    radius: 0.5,
    heavy: false,
    eyes: 0xff3030,
    fearsFire: true,
    ranged: { projectile: 'web', min: 3.5, max: 10, aim: 0.45, speed: 13, damage: 3, cooldown: 6, effect: 'slow' },
    grab: { slow: 0.75, seconds: 1.2 },
    fleeBelow: 0.3,
    maxSize: 2.5,
    power: 'Waits on the ceiling and drops on you; spits webs that slow you',
    weakness: 'Very weak to fire, fragile',
  },
  witch: {
    name: 'Bone Witch',
    model: 'mage',
    health: 48,
    wanderSpeed: 1.2,
    chaseSpeed: 3.2,
    damage: 6,
    reach: 1.8,
    windup: 0.5,
    cooldown: 1.6,
    weak: { blunt: 1.2, slash: 1.3, fire: 1.3, explosive: 1.5 },
    crush: 1,
    scale: 1.25,
    radius: 0.46,
    heavy: false,
    eyes: 0x7dff6a,
    tint: 0x6a7a66,
    ranged: { projectile: 'curse', min: 4, max: 13, aim: 0.85, speed: 9, damage: 13, cooldown: 3.4, effect: 'drain' },
    fleeBelow: 0,
    maxSize: 2.2,
    power: 'Curses from afar (drains stamina), vanishes when you get close, raises the dead',
    weakness: 'Fragile, and stands still while casting: rush her',
  },
  mummy: {
    name: 'Mummy',
    model: 'rogue',
    health: 110,
    wanderSpeed: 0.9,
    chaseSpeed: 2.3,
    damage: 14,
    reach: 2.0,
    windup: 0.6,
    cooldown: 1.6,
    weak: { blunt: 0.8, slash: 1, fire: 2.6, explosive: 1.2 },
    crush: 0.6,
    scale: 1.35,
    radius: 0.55,
    heavy: true,
    eyes: 0x55ff9a,
    tint: 0xc8b896,
    grab: { slow: 0.45, seconds: 2.4 },
    maxSize: 2.2,
    power: 'Tough, its grip holds you in place, heals itself slowly',
    weakness: 'Slow; old bandages burn: fire hurts it a lot and stops its healing',
  },
  brute: {
    name: 'Rage Brute',
    model: 'barbarian',
    health: 170,
    wanderSpeed: 1.3,
    chaseSpeed: 3.3,
    damage: 26,
    reach: 2.5,
    windup: 0.62,
    cooldown: 1.7,
    weak: { blunt: 1, slash: 1, fire: 1.1, explosive: 1.4 },
    crush: 0.5,
    scale: 1.55,
    radius: 0.66,
    heavy: true,
    eyes: 0xff3a1a,
    tint: 0xb06a58,
    maxSize: 2.1,
    power: 'Charges, and goes berserk when hurt (faster, harder hits)',
    weakness: 'Out of breath after a charge (takes 50% more damage); walls stop its charge',
  },
  archer: {
    name: 'Skeleton Archer',
    model: 'skel_rogue',
    health: 34,
    wanderSpeed: 1.3,
    chaseSpeed: 3.6,
    damage: 5,
    reach: 1.7,
    windup: 0.45,
    cooldown: 1.4,
    weak: { blunt: 1.5, slash: 0.8, fire: 1.5, explosive: 1.5 },
    crush: 1,
    scale: 1.3,
    radius: 0.46,
    heavy: false,
    eyes: 0xffd040,
    ranged: { projectile: 'bolt', min: 4.5, max: 15, aim: 0.75, speed: 19, damage: 13, cooldown: 2.6 },
    fleeBelow: 0,
    maxSize: 2.2,
    power: 'Shoots crossbow bolts from a distance and keeps away from you',
    weakness: 'Weak up close, slow to reload; a raised shield stops its bolts',
  },
  rabbit: {
    name: 'Evil Rabbit',
    model: 'rabbit',
    health: 12,
    wanderSpeed: 1.8,
    chaseSpeed: 6.3,
    damage: 5,
    reach: 1.3,
    windup: 0.22,
    cooldown: 0.8,
    weak: { blunt: 1.2, slash: 1.2, fire: 1.5, explosive: 2 },
    crush: 1,
    scale: 1,
    radius: 0.32,
    heavy: false,
    eyes: 0xff1010,
    fleeBelow: 0.99,
    maxSize: 2.5,
    power: 'Hunts in packs, very fast, its scream wakes the others',
    weakness: 'One good hit kills it; it runs when hurt or alone',
  },
};

/** Weights for a random monster size (§11.5): most are normal, some big, a few giants. */
export const MONSTER_SIZE = { normal: 0.62, big: 0.26, giant: 0.12 } as const;

/** Roll a size factor (1 … def.maxSize). `r1`, `r2` are random numbers in [0, 1). */
export function rollMonsterSize(kind: MonsterKind, r1: number, r2: number): number {
  const max = MONSTERS[kind].maxSize;
  if (max <= 1) return 1;
  const band = r1 < MONSTER_SIZE.normal ? [1, 1.15] : r1 < MONSTER_SIZE.normal + MONSTER_SIZE.big ? [1.2, 1.65] : [1.75, max];
  return Math.min(max, band[0] + (band[1] - band[0]) * r2);
}

/**
 * What a size does (§11.5): bigger means more health and harder hits, a longer reach, but slower.
 * Giants (×1.7 or more) shrug off knockback.
 */
export function sizeStats(size: number) {
  return {
    health: Math.pow(size, 1.5),
    damage: Math.pow(size, 0.65),
    reach: Math.min(1.6, Math.pow(size, 0.5)),
    speed: Math.pow(size, -0.22),
    radius: Math.min(1.7, size),
    heavy: size >= 1.7,
  };
}

/** §11.3 The Warden's rules. */
export const WARDEN = {
  /** Floors where it appears (from the 2nd Shift on Floors 3–5; at the stairway on Floor 6). */
  fromFloor: 3,
  fromShift: 2,
  finalFloor: 6,
  charge: { speed: 7, seconds: 2, roar: 1, every: 9, minDist: 5, maxDist: 16 },
  hearRange: 30,
  stunSeconds: 15,
  grenadeStun: 5,
  fireBackOff: 3,
} as const;

// ---------- difficulty (§2) ----------
export type Difficulty = 'easy' | 'normal' | 'hard' | 'hardcore';

export interface DifficultyDef {
  name: string;
  /** Shift timer multiplier. */
  shift: number;
  /** Off a sigil at a Shift: lose this share of max health; 'downed' knocks you down, 'death' kills. */
  crush: number | 'downed' | 'death';
  monsterDamage: number;
  /** Loose item count multiplier. */
  items: number;
  /** Tries of a floor per run (Infinity = unlimited). */
  retries: number;
  /** Health back in the Rest Chamber between floors (Infinity = full). */
  restHeal: number;
  /** Rare item odds (%). */
  rare: number;
  /** Explosive damage to yourself (friendly fire). */
  selfBlast: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  easy: { name: 'Easy', shift: 1.2, crush: 0.3, monsterDamage: 0.7, items: 1.3, retries: Infinity, restHeal: Infinity, rare: 10, selfBlast: 0.3 },
  normal: { name: 'Normal', shift: 1, crush: 0.6, monsterDamage: 1, items: 1, retries: Infinity, restHeal: Infinity, rare: 10, selfBlast: 0.5 },
  hard: { name: 'Hard', shift: 0.9, crush: 'downed', monsterDamage: 1.3, items: 0.85, retries: 3, restHeal: 50, rare: 7, selfBlast: 0.75 },
  hardcore: { name: 'Hardcore', shift: 0.8, crush: 'death', monsterDamage: 1.5, items: 0.7, retries: 0, restHeal: 30, rare: 7, selfBlast: 1 },
};

// ---------- starting kits (§17) ----------
export type KitName = 'wanderer' | 'brawler' | 'medic' | 'scout' | 'demolisher' | 'pyro';

export interface KitDef {
  name: string;
  /** Items in the backpack (or hand, for a weapon). Everyone also starts with a lit torch. */
  items: { kind: ItemKind; count?: number }[];
  /** Deepest floor reached needed to unlock it (0 = from the start). */
  unlockFloor: number;
  unlockText: string;
}

/** §17 kits. Candles and glow sticks are not in the game yet: the Medic gets a Medkit + Herbs and the Scout night goggles. */
export const KITS: Record<KitName, KitDef> = {
  wanderer: { name: 'Wanderer', items: [{ kind: 'chalk', count: 20 }], unlockFloor: 0, unlockText: 'Default' },
  brawler: { name: 'Brawler', items: [{ kind: 'bat' }], unlockFloor: 2, unlockText: 'Reach Floor 2' },
  medic: { name: 'Medic', items: [{ kind: 'medkit' }, { kind: 'herbs', count: 2 }], unlockFloor: 3, unlockText: 'Finish Floor 2' },
  scout: { name: 'Scout', items: [{ kind: 'compass', count: 2 }, { kind: 'mapscroll' }, { kind: 'goggles' }], unlockFloor: 3, unlockText: 'Reach Floor 3' },
  demolisher: { name: 'Demolisher', items: [{ kind: 'grenade', count: 2 }], unlockFloor: 4, unlockText: 'Reach Floor 4' },
  pyro: { name: 'Pyro', items: [{ kind: 'firestick' }, { kind: 'flint', count: 3 }], unlockFloor: 5, unlockText: 'Reach Floor 5' },
};

/** Rest Chamber Swap Shrine (§17): trade 2 items for 1 random item of a higher tier. */
export const SWAP_SHRINE = { give: 2 } as const;

/** Lore Stones: one per floor (§3). */
export const LORE: readonly string[] = [
  'The first Seekers came for the Heart of the mountain. The mountain came for them.',
  'Every five minutes the stone breathes. Those who stood on the old sigils lived to write this.',
  'The dead here do not rest. They were Seekers too, before the walls closed on them.',
  'The Warden was the first keeper of the labyrinth. It still keeps it, and it still listens.',
  'Fire was the only friend we had. The skeletons that remember burning keep their distance.',
  'At the bottom the walls stop moving. What waits there has been waiting since the mountain was young.',
];
