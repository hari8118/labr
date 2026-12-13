import { ITEMS, TORCH_BURN, WEAPONS, type ItemKind, type WeaponKind } from '@ld/shared';

export interface Slot {
  kind: ItemKind;
  count: number;
}

export interface InventoryState {
  weapon: WeaponKind;
  durability: number;
  pack: (Slot | null)[];
  torch: number;
}

/** Main hand + torch + 3 backpack slots (§9.1). Rune Stones take a slot each. */
export class Inventory {
  weapon: WeaponKind = 'fists';
  durability = Infinity;
  pack: (Slot | null)[] = [null, null, null];
  /** Seconds of torch fuel left. */
  torch = TORCH_BURN;

  get runes(): number {
    return this.pack.reduce((n, s) => n + (s?.kind === 'rune' ? s.count : 0), 0);
  }

  /** Can this item go into the backpack (a free slot or a stack with room)? */
  hasRoom(kind: ItemKind): boolean {
    const def = ITEMS[kind];
    return this.pack.some((s) => !s || (s.kind === kind && s.count < def.stack));
  }

  addToPack(kind: ItemKind, count = 1): boolean {
    const def = ITEMS[kind];
    const stack = this.pack.find((s) => s && s.kind === kind && s.count < def.stack);
    if (stack) {
      stack.count = Math.min(def.stack, stack.count + count);
      return true;
    }
    const free = this.pack.indexOf(null);
    if (free < 0) return false;
    this.pack[free] = { kind, count };
    return true;
  }

  /** Remove one item from a slot; returns its kind. */
  takeOne(index: number): ItemKind | null {
    const s = this.pack[index];
    if (!s) return null;
    s.count--;
    if (s.count <= 0) this.pack[index] = null;
    return s.kind;
  }

  /** Remove every Rune Stone (placed in the altar). Returns how many. */
  takeRunes(): number {
    let n = 0;
    this.pack.forEach((s, i) => {
      if (s?.kind === 'rune') {
        n += s.count;
        this.pack[i] = null;
      }
    });
    return n;
  }

  /** Equip a weapon; returns the weapon that was in the hand (to drop), if any. */
  equip(kind: WeaponKind, durability = WEAPONS[kind].durability): { kind: WeaponKind; durability: number } | null {
    const old = this.weapon === 'fists' ? null : { kind: this.weapon, durability: this.durability };
    this.weapon = kind;
    this.durability = durability;
    return old;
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
    return { weapon: this.weapon, durability: this.durability, pack: this.pack.map((s) => (s ? { ...s } : null)), torch: this.torch };
  }

  load(s: InventoryState): void {
    this.weapon = s.weapon;
    this.durability = s.durability;
    this.pack = s.pack.map((x) => (x ? { ...x } : null));
    this.torch = s.torch;
  }

  reset(): void {
    this.load({ weapon: 'fists', durability: Infinity, pack: [null, null, null], torch: TORCH_BURN });
  }
}
