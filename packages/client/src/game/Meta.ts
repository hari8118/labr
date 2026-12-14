import type { HeroState } from '@ld/shared';
import { KITS, type Difficulty, type KitName } from '@ld/shared';
import type { InventoryState } from './Inventory';

/** Records and achievements (§17), kept on the device. */
export interface Records {
  deepest: number;
  floorsCleared: number;
  runs: number;
  wins: number;
  kills: number;
  crushedByShift: number;
  shiftsSurvived: number;
  trapsTriggered: number;
  chestsOpened: number;
  wardenStuns: number;
  wardenKills: number;
  /** Fastest floor in seconds (0 = none yet). */
  fastestFloor: number;
  /** Floors whose Lore Stone was found (1..6). */
  lore: number[];
}

/** A run in progress, saved at the start of each floor (the Rest Chamber checkpoint, §17). */
export interface RunSave {
  version: 2;
  difficulty: Difficulty;
  kit: KitName;
  floor: number;
  inv: InventoryState;
  health: number;
  /** Tries left on this floor and later ones (Hard 3, Hardcore 0; -1 = unlimited). */
  retries: number;
  stats: RunStats;
  /** Level, experience and perks (older saves have none: a fresh level 1). */
  hero?: HeroState;
}

export interface RunStats {
  kills: number;
  shifts: number;
  seconds: number;
  chests: number;
  traps: number;
}

const RECORDS_KEY = 'ld.records.v1';
const RUN_KEY = 'ld.run.v2';

const NO_RECORDS: Records = {
  deepest: 0,
  floorsCleared: 0,
  runs: 0,
  wins: 0,
  kills: 0,
  crushedByShift: 0,
  shiftsSurvived: 0,
  trapsTriggered: 0,
  chestsOpened: 0,
  wardenStuns: 0,
  wardenKills: 0,
  fastestFloor: 0,
  lore: [],
};

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable */
  }
}

export class Meta {
  records: Records = { ...NO_RECORDS, ...(read<Partial<Records>>(RECORDS_KEY) ?? {}) };

  saveRecords(): void {
    write(RECORDS_KEY, this.records);
  }

  /** The saved run, if any and if it is from this version. */
  get run(): RunSave | null {
    const r = read<RunSave>(RUN_KEY);
    return r && r.version === 2 ? r : null;
  }

  saveRun(r: RunSave): void {
    write(RUN_KEY, r);
  }

  clearRun(): void {
    write(RUN_KEY, null);
  }

  kitUnlocked(k: KitName): boolean {
    return this.records.deepest >= KITS[k].unlockFloor;
  }

  reachFloor(n: number): string[] {
    const before = (Object.keys(KITS) as KitName[]).filter((k) => this.kitUnlocked(k));
    this.records.deepest = Math.max(this.records.deepest, n);
    this.saveRecords();
    return (Object.keys(KITS) as KitName[]).filter((k) => this.kitUnlocked(k) && !before.includes(k)).map((k) => KITS[k].name);
  }

  addLore(floor: number): boolean {
    if (this.records.lore.includes(floor)) return false;
    this.records.lore.push(floor);
    this.records.lore.sort((a, b) => a - b);
    this.saveRecords();
    return true;
  }

  bump(key: keyof Omit<Records, 'lore' | 'fastestFloor' | 'deepest'>, n = 1): void {
    this.records[key] += n;
    this.saveRecords();
  }
}
