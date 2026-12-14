import {
  GRENADE,
  HEAVY_ATTACK,
  HEFT_REGEN,
  SHIELD,
  SHIFT,
  VEST,
  WEAPONS,
  type DamageType,
  type MonsterDef,
  type WeaponKind,
} from './content';

/** Damage math (§9, §10), shared so the co-op server will use the same numbers. */

export interface SwingOptions {
  /** Held Attack for 0.6 s (§9.2). */
  heavy?: boolean;
  /** Started without enough stamina: a weak swing. */
  weak?: boolean;
}

/** Damage of one melee hit before the target's weaknesses. */
export function meleeDamage(kind: WeaponKind, o: SwingOptions = {}): number {
  return WEAPONS[kind].damage * (o.heavy ? HEAVY_ATTACK.damage : 1) * (o.weak ? 0.5 : 1);
}

/** Stamina a swing costs. */
export function swingStamina(kind: WeaponKind, heavy = false): number {
  return WEAPONS[kind].stamina * (heavy ? HEAVY_ATTACK.stamina : 1);
}

/** How far a hit pushes a monster (in the weapon's knockback units). */
export function swingKnockback(kind: WeaponKind, heavy = false): number {
  return WEAPONS[kind].knockback * (heavy ? HEAVY_ATTACK.knockback : 1);
}

/** Damage after the target's weakness or resistance to the damage type (§10). */
export function afterWeakness(def: MonsterDef, amount: number, type: DamageType): number {
  return amount * (def.weak[type] ?? 1);
}

/** Grenade damage at a distance (§9.3): 80 at the center falling to 20 at 3.5 m, nothing beyond. */
export function grenadeDamage(distance: number): number {
  if (distance > GRENADE.radius) return 0;
  return GRENADE.damage + (GRENADE.minDamage - GRENADE.damage) * (distance / GRENADE.radius);
}

/** Damage for a player caught off a sigil by a Shift (§2: 60% of max health on Normal). */
export function crushDamage(maxHealth: number, fraction: number = SHIFT.crushFraction): number {
  return Math.round(maxHealth * fraction);
}

/** Damage after a Leather Vest (−20% while it has points) and a raised shield facing the blow. */
export function armorDamage(
  amount: number,
  o: { vest: number; shield: number; frontal: boolean },
): { taken: number; vestUsed: number; shieldUsed: number } {
  let taken = amount;
  let shieldUsed = 0;
  let vestUsed = 0;
  if (o.shield > 0 && o.frontal) {
    shieldUsed = Math.min(o.shield, taken * SHIELD.block);
    taken -= shieldUsed;
  }
  if (o.vest > 0 && taken > 0) {
    const cut = taken * VEST.reduce;
    taken -= cut;
    vestUsed = Math.min(o.vest, amount);
  }
  return { taken, vestUsed, shieldUsed };
}

/** Stamina regeneration multiplier for the weapon in hand (§8.1). */
export function staminaRegenFactor(kind: WeaponKind): number {
  return HEFT_REGEN[WEAPONS[kind].heft];
}
