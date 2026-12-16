import type { ItemKind, MonsterKind } from './content';

/**
 * The six worlds (GAME_DESIGN.md §6): every floor has its own look, light and monsters.
 * Floors 1–6 visit them in order; Endless floors cycle through them again, harder.
 */
export type WorldId = 'catacombs' | 'ossuary' | 'hedge' | 'energy' | 'frost' | 'magma';

export interface WorldDef {
  id: WorldId;
  name: string;
  /** One line under the floor banner. */
  tagline: string;
  /** Colour of the dark (fog and background). */
  fog: number;
  /** Ambient light colour and strength. */
  ambient: number;
  ambientK: number;
  /** Colour of the wall sconce flames and their light. */
  flame: number;
  /** Safe sigils glow in this colour. */
  sigil: number;
  /** Floating motes in the air: dust, ash, snow, sparks, spores. */
  motes: { color: number; count: number; fall: number; size: number };
  /** Monster weights for spawns on this floor. */
  mobs: Partial<Record<MonsterKind, number>>;
  /** Steps out of the walls at each Shift. */
  shiftMob: MonsterKind;
  /** Guards the Rune Vault. */
  guard: MonsterKind;
  /** Items this world gives more of (spawn weight multipliers). */
  items: Partial<Record<ItemKind, number>>;
  /** Damp or icy surfaces: shinier floors and walls. */
  wet?: boolean;
}

export const WORLDS: Record<WorldId, WorldDef> = {
  catacombs: {
    id: 'catacombs',
    wet: true,
    items: { bat: 1.3, torch: 1.2 },
    name: 'The Stone Catacombs',
    tagline: 'Grey mountain stone, old bones, older dark.',
    fog: 0x050507,
    ambient: 0x8a8fa0,
    ambientK: 1,
    flame: 0xffa040,
    sigil: 0x3f6dff,
    motes: { color: 0xbfb6a8, count: 120, fall: 0.05, size: 0.05 },
    mobs: { crawler: 5, stalker: 2, spider: 3, rabbit: 2, archer: 1 },
    shiftMob: 'knight',
    guard: 'crawler',
  },
  ossuary: {
    id: 'ossuary',
    items: { bat: 1.8, shield: 1.6 },
    name: 'The Skull Ossuary',
    tagline: 'Walls of skulls. They watch you pass.',
    fog: 0x07050a,
    ambient: 0x9a8a7a,
    ambientK: 0.95,
    flame: 0xffc070,
    sigil: 0x6f5bff,
    motes: { color: 0xd8ccb8, count: 140, fall: 0.08, size: 0.05 },
    mobs: { crawler: 3, stalker: 3, archer: 3, mummy: 2, spider: 1, witch: 1 },
    shiftMob: 'knight',
    guard: 'archer',
  },
  hedge: {
    id: 'hedge',
    items: { herbs: 2, firestick: 1.8 },
    name: 'The Thorn Hedge',
    tagline: 'A maze of black vines. Something nests in the leaves.',
    fog: 0x030805,
    ambient: 0x6f9a6a,
    ambientK: 0.9,
    flame: 0xffb050,
    sigil: 0x3fd0ff,
    motes: { color: 0x9cff7a, count: 90, fall: -0.02, size: 0.06 },
    mobs: { rabbit: 4, spider: 3, witch: 2, crawler: 2, stalker: 1 },
    shiftMob: 'brute',
    guard: 'witch',
  },
  energy: {
    id: 'energy',
    items: { goggles: 1.8, flare: 1.6, grenade: 1.3 },
    name: 'The Energy Fields',
    tagline: 'Walls of living light. They hum, and they hate you.',
    fog: 0x04040c,
    ambient: 0x7a8cff,
    ambientK: 1.1,
    flame: 0x8ac8ff,
    sigil: 0xff5bd8,
    motes: { color: 0x8ad8ff, count: 160, fall: -0.1, size: 0.05 },
    mobs: { witch: 3, archer: 3, stalker: 2, spider: 2, crawler: 1 },
    shiftMob: 'knight',
    guard: 'witch',
  },
  frost: {
    id: 'frost',
    wet: true,
    items: { torch: 1.8, flint: 2, firestick: 1.5 },
    name: 'The Frozen Crypt',
    tagline: 'Ice and frost. The dead keep well here.',
    fog: 0x050a10,
    ambient: 0x9ac0e0,
    ambientK: 1.05,
    flame: 0xffb878,
    sigil: 0x4fe0ff,
    motes: { color: 0xeaf6ff, count: 220, fall: 0.35, size: 0.06 },
    mobs: { mummy: 3, archer: 2, rabbit: 2, stalker: 2, brute: 1, spider: 1 },
    shiftMob: 'brute',
    guard: 'mummy',
  },
  magma: {
    id: 'magma',
    items: { medkit: 1.8, vest: 2, sword: 1.4 },
    name: 'The Magma Forge',
    tagline: 'Black rock and rivers of fire under your feet.',
    fog: 0x0c0403,
    ambient: 0xff9a70,
    ambientK: 1,
    flame: 0xff7a30,
    sigil: 0x3f8dff,
    motes: { color: 0xffa040, count: 160, fall: -0.25, size: 0.05 },
    mobs: { brute: 3, witch: 2, crawler: 2, stalker: 2, mummy: 1, archer: 1 },
    shiftMob: 'knight',
    guard: 'brute',
  },
};

export const WORLD_ORDER: readonly WorldId[] = ['catacombs', 'ossuary', 'hedge', 'energy', 'frost', 'magma'];

/** The world of a floor: 1–6 in order, then they repeat (Endless). */
export function worldOf(floor: number): WorldDef {
  return WORLDS[WORLD_ORDER[(Math.max(1, floor) - 1) % WORLD_ORDER.length]];
}

/** Pick a monster for a spawn on this floor by the world's weights. `r` in [0, 1). */
export function pickMob(floor: number, r: number): MonsterKind {
  const mobs = Object.entries(worldOf(floor).mobs) as [MonsterKind, number][];
  const total = mobs.reduce((a, [, w]) => a + w, 0);
  let x = r * total;
  for (const [k, w] of mobs) {
    x -= w;
    if (x <= 0) return k;
  }
  return mobs[0][0];
}
