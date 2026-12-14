import { describe, expect, it } from 'vitest';
import {
  afterWeakness,
  crushDamage,
  ELITE_LOOT,
  GRENADE,
  grenadeDamage,
  HEALS,
  HEAVY_ATTACK,
  ITEMS,
  meleeDamage,
  MONSTERS,
  PLAYER,
  SECOND_WIND,
  SHIFT,
  staminaRegenFactor,
  swingKnockback,
  swingStamina,
  TORCH_BURN,
  WEAPONS,
} from '../src';

/** The numbers in GAME_DESIGN.md that the game must match. */
describe('combat numbers follow the plan', () => {
  it('weapons match §9.2', () => {
    expect(WEAPONS.fists).toMatchObject({ damage: 5, rate: 2.0, reach: 1.4, stamina: 4 });
    expect(WEAPONS.bat).toMatchObject({ damage: 15, rate: 1.6, reach: 2.0, stamina: 8, durability: 40, heft: 'medium' });
    expect(WEAPONS.sword).toMatchObject({ damage: 28, rate: 1.0, reach: 2.4, arc: 100, stamina: 12, durability: 60, maxTargets: 3, heft: 'heavy' });
    expect(WEAPONS.firestick).toMatchObject({ damage: 10, rate: 1.4, reach: 1.8, stamina: 6, durability: 25, heft: 'light' });
    expect(WEAPONS.firestick.burn).toEqual({ dps: 4, seconds: 3 });
  });

  it('a heavy attack is ×1.8 damage for ×2 stamina (§9.2)', () => {
    expect(HEAVY_ATTACK.holdSeconds).toBe(0.6);
    expect(meleeDamage('sword', { heavy: true })).toBeCloseTo(28 * 1.8);
    expect(swingStamina('bat', true)).toBe(16);
    expect(swingStamina('bat')).toBe(8);
    expect(swingKnockback('bat', true)).toBeGreaterThan(swingKnockback('bat'));
  });

  it('a weak (tired) swing does half damage', () => {
    expect(meleeDamage('bat', { weak: true })).toBe(7.5);
    expect(meleeDamage('bat', { weak: true, heavy: true })).toBeCloseTo(15 * 1.8 * 0.5);
  });

  it('weapon weight slows stamina regeneration (§8.1)', () => {
    expect(staminaRegenFactor('fists')).toBe(1);
    expect(staminaRegenFactor('firestick')).toBe(1);
    expect(staminaRegenFactor('bat')).toBe(0.9);
    expect(staminaRegenFactor('sword')).toBe(0.8);
  });

  it('grenades follow §9.3: 80 at the center, 20 at 3.5 m, nothing beyond', () => {
    expect(grenadeDamage(0)).toBe(80);
    expect(grenadeDamage(GRENADE.radius)).toBeCloseTo(20);
    expect(grenadeDamage(1.75)).toBeCloseTo(50);
    expect(grenadeDamage(3.6)).toBe(0);
    expect(GRENADE.fuse).toBe(2.5);
    expect(GRENADE.breachRadius).toBe(1);
    expect(PLAYER.noiseGrenade).toBe(40);
  });

  it('the Shift crushes for 60% of max health on Normal (§2)', () => {
    expect(crushDamage(100)).toBe(60);
    expect(SHIFT.crushFraction).toBe(0.6);
  });

  it('weaknesses multiply damage (§10)', () => {
    for (const def of Object.values(MONSTERS)) {
      for (const type of ['blunt', 'slash', 'fire', 'explosive'] as const) {
        expect(afterWeakness(def, 10, type)).toBeCloseTo(10 * (def.weak[type] ?? 1));
      }
    }
  });

  it('healing, torch and Second Wind match §8.3, §9.4 and §9.6', () => {
    expect(HEALS.medkit).toEqual({ amount: 60, seconds: 2 });
    expect(HEALS.herbs).toEqual({ amount: 20, seconds: 5 });
    expect(TORCH_BURN).toBe(360);
    expect(SECOND_WIND.downedSeconds).toBe(10);
    expect(ITEMS.medkit.stack).toBe(2);
    expect(ITEMS.herbs.stack).toBe(3);
  });

  it('elite guards drop real loot', () => {
    expect(ELITE_LOOT.length).toBeGreaterThan(0);
    for (const k of ELITE_LOOT) expect(ITEMS[k]).toBeDefined();
  });
});
