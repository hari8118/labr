import { ITEM_CHARGE, ITEMS, PACK_SLOTS, TORCH_BURN, VEST, WEAPONS, type ItemKind, type WeaponKind } from '@ld/shared';

export interface Slot {
  kind: ItemKind;
  count: number;
  /** Goggle battery seconds or shield points (items with a charge). */
  charge?: number;
}

export interface InventoryState {
  weapon: WeaponKind;
  durability: number;
  pack: (Slot | null)[];
  torch: number;
  armor: number;
  satchel: boolean;
  torchUp?: boolean;
}

/**
 * Main hand + torch + 3 backpack slots (5 with a Satchel, §9.1). Rune Stones take a slot each.
 * The off hand holds the torch, or a raised Wooden Shield instead (§9.5). Night Goggles are worn,
 * and put the torch away while they are on.
 */
export class Inventory {
  weapon: WeaponKind = 'fists';
  durability = Infinity;
  pack: (Slot | null)[] = new Array(PACK_SLOTS.base).fill(null);
  /** Seconds of torch fuel left. */
  torch = TORCH_BURN;
  /** Leather Vest points left (0 = no vest). */
  armor = 0;
  satchel = false;
  /** Backpack slot of the raised shield, or -1 (torch in hand). */
  shieldSlot = -1;
  /** Backpack slot of the goggles being worn, or -1. */
  gogglesSlot = -1;
  /** The torch is held up (false: lowered and hidden by the player, for stealth). */
  torchUp = true;

  get runes(): number {
    return this.pack.reduce((n, s) => n + (s?.kind === 'rune' ? s.count : 0), 0);
  }

  get shield(): Slot | null {
    const s = this.shieldSlot >= 0 ? this.pack[this.shieldSlot] : null;
    return s?.kind === 'shield' ? s : null;
  }

  get goggles(): Slot | null {
    const s = this.gogglesSlot >= 0 ? this.pack[this.gogglesSlot] : null;
    return s?.kind === 'goggles' ? s : null;
  }

  /** The torch is in your hand and burning (not put away for the shield or goggles). */
  get torchLit(): boolean {
    return this.torch > 0 && this.torchUp && !this.shield && !this.goggles;
  }

  /** Spare torches in the backpack. */
  get spareTorches(): number {
    return this.pack.reduce((n, s) => n + (s?.kind === 'torch' ? s.count : 0), 0);
  }

  has(kind: ItemKind): boolean {
    return this.pack.some((s) => s?.kind === kind);
  }

  find(kind: ItemKind): number {
    return this.pack.findIndex((s) => s?.kind === kind);
  }

  /** Can this item go into the backpack (a free slot or a stack with room)? */
  hasRoom(kind: ItemKind): boolean {
    const def = ITEMS[kind];
    if (def.slot === 'weapon') return this.pack.includes(null);
    return this.pack.some((s) => !s || (s.kind === kind && s.count + def.uses <= def.stack && ITEM_CHARGE[kind] === undefined));
  }

  /** Add to the backpack. `count` = units (uses for chalk/compass/flint). */
  addToPack(kind: ItemKind, count = ITEMS[kind].uses, charge?: number): boolean {
    const def = ITEMS[kind];
    if (def.slot === 'weapon') {
      // a spare weapon: one per slot, its charge is its durability
      const free = this.pack.indexOf(null);
      if (free < 0) return false;
      this.pack[free] = { kind, count: 1, charge: charge ?? WEAPONS[kind as WeaponKind].durability };
      return true;
    }
    if (ITEM_CHARGE[kind] === undefined) {
      const stack = this.pack.find((s) => s && s.kind === kind && s.count + count <= def.stack);
      if (stack) {
        stack.count += count;
        return true;
      }
    }
    const free = this.pack.indexOf(null);
    if (free < 0) return false;
    this.pack[free] = { kind, count: Math.min(def.stack, count), charge: ITEM_CHARGE[kind] !== undefined ? (charge ?? ITEM_CHARGE[kind]) : undefined };
    return true;
  }

  /** Remove one unit from a slot; returns its kind. */
  takeOne(index: number): ItemKind | null {
    const s = this.pack[index];
    if (!s) return null;
    s.count--;
    if (s.count <= 0) this.clearSlot(index);
    return s.kind;
  }

  /** Empty a slot (dropped, used up or broken). */
  clearSlot(index: number): void {
    this.pack[index] = null;
    if (index === this.shieldSlot) this.shieldSlot = -1;
    if (index === this.gogglesSlot) this.gogglesSlot = -1;
  }

  /** Remove every Rune Stone (placed in the altar). Returns how many. */
  takeRunes(): number {
    let n = 0;
    this.pack.forEach((s, i) => {
      if (s?.kind === 'rune') {
        n += s.count;
        this.clearSlot(i);
      }
    });
    return n;
  }

  /** The Satchel: +2 slots for the rest of the run. */
  addSatchel(): void {
    this.satchel = true;
    while (this.pack.length < PACK_SLOTS.satchel) this.pack.push(null);
  }

  wearVest(): void {
    this.armor = VEST.points;
  }

  /** Equip a weapon; returns the weapon that was in the hand (to drop), if any. */
  equip(kind: WeaponKind, durability = WEAPONS[kind].durability): { kind: WeaponKind; durability: number } | null {
    const old = this.weapon === 'fists' ? null : { kind: this.weapon, durability: this.durability };
    this.weapon = kind;
    this.durability = durability;
    return old;
  }

  /** Put the weapon in hand into the backpack (fists ready). False if there is no room. */
  stowWeapon(): boolean {
    if (this.weapon === 'fists') return false;
    const free = this.pack.indexOf(null);
    if (free < 0) return false;
    this.pack[free] = { kind: this.weapon, count: 1, charge: this.durability };
    this.weapon = 'fists';
    this.durability = Infinity;
    return true;
  }

  /** Take a weapon out of the backpack; the one in hand goes into its slot. */
  equipFromPack(index: number): boolean {
    const s = this.pack[index];
    if (!s || ITEMS[s.kind].slot !== 'weapon') return false;
    const old = this.weapon;
    const oldDur = this.durability;
    this.weapon = s.kind as WeaponKind;
    this.durability = s.charge ?? WEAPONS[this.weapon].durability;
    this.pack[index] = old === 'fists' ? null : { kind: old, count: 1, charge: oldDur };
    return true;
  }

  /** Light a spare torch from the backpack. */
  lightSpare(): boolean {
    const i = this.find('torch');
    if (i < 0) return false;
    this.takeOne(i);
    this.torch = TORCH_BURN;
    this.torchUp = true;
    return true;
  }

  /** Empty the main hand (the weapon was thrown). */
  unequip(): void {
    this.weapon = 'fists';
    this.durability = Infinity;
  }

  /** One swing landed. Returns true if the weapon broke. */
  wear(): boolean {
    if (this.weapon === 'fists') return false;
    this.durability--;
    if (this.durability <= 0) {
      this.weapon = 'fists';
      this.durability = Infinity;
      return true;
    }
    return false;
  }

  save(): InventoryState {
    return {
      weapon: this.weapon,
      durability: this.durability,
      pack: this.pack.map((s) => (s ? { ...s } : null)),
      torch: this.torch,
      armor: this.armor,
      satchel: this.satchel,
      torchUp: this.torchUp,
    };
  }

  load(s: InventoryState): void {
    this.weapon = s.weapon;
    this.durability = s.durability ?? Infinity;
    this.satchel = !!s.satchel;
    this.pack = new Array(this.satchel ? PACK_SLOTS.satchel : PACK_SLOTS.base).fill(null);
    s.pack.forEach((x, i) => {
      if (i < this.pack.length) this.pack[i] = x ? { ...x } : null;
    });
    this.torch = s.torch;
    this.armor = s.armor ?? 0;
    this.torchUp = s.torchUp ?? true;
    this.shieldSlot = -1;
    this.gogglesSlot = -1;
  }

  reset(): void {
    this.load({ weapon: 'fists', durability: Infinity, pack: [], torch: TORCH_BURN, armor: 0, satchel: false });
  }
}
