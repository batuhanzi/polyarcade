import { describe, expect, it } from 'vitest';
import {
  BASE_MAX_HP,
  BASE_MOVE_SPEED,
  BASE_PICKUP_RADIUS,
  UPGRADE_DEFS,
  VITALITY_HEAL_ON_PICK,
  VITALITY_HP_PER_LEVEL,
  applyUpgrade,
  computeBuildStats,
  createInitialBuildState,
  createInitialLevels,
  generateUpgradeChoices,
  getAvailableUpgrades,
  xpRequiredForLevel,
  type UpgradeLevels,
} from '../upgrades';

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Orbit Swarm upgrades system', () => {
  it('generates 3 distinct valid upgrades from the pool across repeated rolls', () => {
    const levels = createInitialLevels();
    const rng = makeSeededRng(42);
    const validIds = new Set(UPGRADE_DEFS.map((u) => u.id));

    for (let i = 0; i < 40; i++) {
      const choices = generateUpgradeChoices(levels, 3, rng);
      expect(choices).toHaveLength(3);

      const seen = new Set<string>();
      for (const def of choices) {
        expect(validIds.has(def.id)).toBe(true);
        expect(seen.has(def.id)).toBe(false);
        expect(levels[def.id]).toBeLessThan(def.maxLevel);
        seen.add(def.id);
      }
    }
  });

  it('respects max levels and excludes maxed upgrades from pool generation', () => {
    const levels: UpgradeLevels = createInitialLevels();
    for (const def of UPGRADE_DEFS) {
      levels[def.id] = def.maxLevel;
    }

    // All maxed -> empty pool
    expect(getAvailableUpgrades(levels)).toHaveLength(0);
    expect(generateUpgradeChoices(levels, 3, makeSeededRng(7))).toHaveLength(0);

    // Leave exactly 2 upgrades below maxLevel -> returns exactly those 2 distinct upgrades
    levels.blades = 2;
    levels.nova = 4;
    const choices = generateUpgradeChoices(levels, 3, makeSeededRng(13));
    expect(choices).toHaveLength(2);
    expect(new Set(choices.map((c) => c.id))).toEqual(new Set(['blades', 'nova']));

    // Applying an already-maxed upgrade is a safe no-op
    const state = {
      levels: { ...levels },
      stats: computeBuildStats(levels),
      hp: BASE_MAX_HP,
    };
    const afterMaxed = applyUpgrade(state, 'pulse');
    expect(afterMaxed).toBe(state);
    expect(afterMaxed.levels.pulse).toBe(5);
  });

  it('scales weapon stats tangibly across levels for all 4 auto-weapons', () => {
    let state = createInitialBuildState();
    expect(state.levels.pulse).toBe(1);
    expect(state.stats.pulse.projectiles).toBe(1);
    expect(state.stats.blades.count).toBe(0);
    expect(state.stats.nova.level).toBe(0);
    expect(state.stats.ricochet.level).toBe(0);

    // Pulse Bolt: Twin Pulse at Lv.2, Pierce at Lv.3, Triple at Lv.4, Quad at Lv.5
    state = applyUpgrade(state, 'pulse');
    expect(state.stats.pulse.projectiles).toBe(2);
    expect(state.stats.pulse.damage).toBeGreaterThan(18);
    state = applyUpgrade(state, 'pulse');
    expect(state.stats.pulse.pierce).toBeGreaterThanOrEqual(1);
    state = applyUpgrade(state, 'pulse');
    expect(state.stats.pulse.projectiles).toBe(3);
    state = applyUpgrade(state, 'pulse');
    expect(state.stats.pulse.projectiles).toBe(4);
    expect(state.stats.pulse.pierce).toBe(2);

    // Orbiting Blades: 2 -> 3 -> 4 -> 5 -> 6
    const expectedBlades = [2, 3, 4, 5, 6];
    for (const count of expectedBlades) {
      state = applyUpgrade(state, 'blades');
      expect(state.stats.blades.count).toBe(count);
    }

    // Nova Shockwave: radius grows and cooldown shortens; Lv.5 unlocks echo
    let prevRadius = 0;
    let prevCd = Infinity;
    for (let lv = 1; lv <= 5; lv++) {
      state = applyUpgrade(state, 'nova');
      expect(state.stats.nova.radius).toBeGreaterThan(prevRadius);
      expect(state.stats.nova.cooldown).toBeLessThan(prevCd);
      prevRadius = state.stats.nova.radius;
      prevCd = state.stats.nova.cooldown;
    }
    expect(state.stats.nova.echo).toBe(true);

    // Ricochet Beam: bounces strictly increase across all 5 levels
    let prevBounces = 0;
    for (let lv = 1; lv <= 5; lv++) {
      state = applyUpgrade(state, 'ricochet');
      expect(state.stats.ricochet.bounces).toBeGreaterThan(prevBounces);
      prevBounces = state.stats.ricochet.bounces;
    }
  });

  it('scales passives properly including Max HP + Heal, Magnet, Move Speed, and Haste', () => {
    let state = createInitialBuildState();
    // Simulate taking damage before picking Hull Plating (vitality)
    state = { ...state, hp: 50 };

    state = applyUpgrade(state, 'vitality');
    expect(state.stats.maxHp).toBe(BASE_MAX_HP + VITALITY_HP_PER_LEVEL);
    expect(state.hp).toBe(50 + VITALITY_HEAL_ON_PICK);

    // Healing should clamp to maxHp when near full
    state = { ...state, hp: state.stats.maxHp };
    state = applyUpgrade(state, 'vitality');
    expect(state.stats.maxHp).toBe(BASE_MAX_HP + 2 * VITALITY_HP_PER_LEVEL);
    expect(state.hp).toBe(state.stats.maxHp);

    // XP Magnet increases pickup radius
    const baseRadius = state.stats.pickupRadius;
    expect(baseRadius).toBe(BASE_PICKUP_RADIUS);
    state = applyUpgrade(state, 'magnet');
    expect(state.stats.pickupRadius).toBeGreaterThan(baseRadius);

    // Thruster Drive increases moveSpeed
    expect(state.stats.moveSpeed).toBe(BASE_MOVE_SPEED);
    state = applyUpgrade(state, 'speed');
    expect(state.stats.moveSpeed).toBeGreaterThan(BASE_MOVE_SPEED);

    // Core Overclock reduces weapon cooldowns and increases blade angular speed
    state = applyUpgrade(state, 'blades');
    const pulseCdBefore = state.stats.pulse.cooldown;
    const bladeSpinBefore = state.stats.blades.angularSpeed;
    state = applyUpgrade(state, 'haste');
    expect(state.stats.pulse.cooldown).toBeLessThan(pulseCdBefore);
    expect(state.stats.blades.angularSpeed).toBeGreaterThan(bladeSpinBefore);
  });

  it('has a strictly increasing XP curve', () => {
    let prev = 0;
    for (let lv = 1; lv <= 20; lv++) {
      const req = xpRequiredForLevel(lv);
      expect(req).toBeGreaterThan(prev);
      prev = req;
    }
  });
});
