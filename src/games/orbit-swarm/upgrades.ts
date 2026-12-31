import { t, type Text } from './tr';
export type UpgradeId =
  | 'pulse'
  | 'blades'
  | 'nova'
  | 'ricochet'
  | 'magnet'
  | 'speed'
  | 'vitality'
  | 'haste';

export type WeaponId = 'pulse' | 'blades' | 'nova' | 'ricochet';

export type UpgradeCategory = 'weapon' | 'passive';

export interface UpgradeDef {
  id: UpgradeId;
  name: Text;
  shortName: Text;
  category: UpgradeCategory;
  maxLevel: number;
  /** Index into ThemePalette.shapes (0..7) */
  colorIndex: number;
  /** Concise description of what reaching `nextLevel` (1..maxLevel) grants */
  describeLevel: (nextLevel: number) => string;
}

export type UpgradeLevels = Record<UpgradeId, number>;

/** Each weapon can evolve once, at its top level and with its passive at EVOLVE_PASSIVE_LEVEL. */
export interface EvolutionDef {
  weapon: WeaponId;
  passive: UpgradeId;
  name: Text;
  shortName: Text;
  description: Text;
}

/** One card of a level-up draft: the next level of an upgrade, or a weapon's evolution */
export interface DraftCard {
  def: UpgradeDef;
  evolution: EvolutionDef | null;
}

export interface PulseWeaponStats {
  level: number;
  projectiles: number;
  damage: number;
  cooldown: number;
  speed: number;
  pierce: number;
  range: number;
  /** Seeker Swarm: how fast bolts turn towards the nearest enemy, in radians per second */
  homing: number;
}

export interface BladesWeaponStats {
  level: number;
  count: number;
  damage: number;
  radius: number;
  angularSpeed: number;
  bladeSize: number;
  /** Twin Halo: radius of the second ring, which spins the other way; 0 without it */
  outerRadius: number;
}

export interface NovaWeaponStats {
  level: number;
  damage: number;
  radius: number;
  cooldown: number;
  knockback: number;
  echo: boolean;
  /** Afterglow: how long a blast leaves its field behind, in seconds; 0 without it */
  fieldTime: number;
  fieldRadius: number;
  /** Damage of a field to each enemy inside, every FIELD_TICK seconds */
  fieldDamage: number;
}

export interface RicochetWeaponStats {
  level: number;
  damage: number;
  bounces: number;
  cooldown: number;
  range: number;
  bounceRange: number;
  /** Targets the beam jumps to from each one it hits */
  forks: number;
}

export interface PlayerBuildStats {
  maxHp: number;
  moveSpeed: number;
  pickupRadius: number;
  fireRateMultiplier: number;
  pulse: PulseWeaponStats;
  blades: BladesWeaponStats;
  nova: NovaWeaponStats;
  ricochet: RicochetWeaponStats;
}

export interface PlayerBuildState {
  levels: UpgradeLevels;
  evolved: readonly WeaponId[];
  stats: PlayerBuildStats;
  hp: number;
}

export const BASE_MAX_HP = 100;
export const BASE_MOVE_SPEED = 225;
export const BASE_PICKUP_RADIUS = 72;
export const VITALITY_HP_PER_LEVEL = 25;
export const VITALITY_HEAL_ON_PICK = 35;

/** Keeps the first evolution of a focused run at around three minutes */
export const EVOLVE_PASSIVE_LEVEL = 3;
/** Fields hurt at this interval, in seconds */
export const FIELD_TICK = 0.4;
/** Speed of enemies and their shots inside a field */
export const FIELD_SLOW = 0.5;

export const EVOLUTIONS: readonly EvolutionDef[] = [
  {
    weapon: 'pulse',
    passive: 'magnet',
    name: 'Seeker Swarm',
    shortName: 'Seeker',
    description: 'Bolts steer themselves and curve from one enemy to the next.',
  },
  {
    weapon: 'blades',
    passive: 'speed',
    name: 'Twin Halo',
    shortName: 'Twin Halo',
    description: 'A second, wider ring of blades spins the other way.',
  },
  {
    weapon: 'nova',
    passive: 'vitality',
    name: 'Afterglow',
    shortName: 'Afterglow',
    description: 'Each blast leaves a field that burns enemies and slows them and their shots.',
  },
  {
    weapon: 'ricochet',
    passive: 'haste',
    name: 'Forked Storm',
    shortName: 'Storm',
    description: 'The beam splits in two at every enemy it hits.',
  },
];

export const UPGRADE_DEFS: readonly UpgradeDef[] = [
  {
    id: 'pulse',
    name: 'Pulse Bolt',
    shortName: 'Pulse',
    category: 'weapon',
    maxLevel: 5,
    colorIndex: 0,
    describeLevel(lv) {
      switch (lv) {
        case 1:
          return t('Auto-aims nearest enemy with crisp vector darts.');
        case 2:
          return t('Twin Pulse: fires 2 bolts per volley with +20% damage.');
        case 3:
          return t('Piercing Bolts: +1 pierce and faster fire cadence.');
        case 4:
          return t('Triple Spread: fires 3 bolts per volley with faster velocity.');
        default:
          return t('Quad Barrage: 4 high-damage bolts with double pierce.');
      }
    },
  },
  {
    id: 'blades',
    name: 'Orbiting Blades',
    shortName: 'Blades',
    category: 'weapon',
    maxLevel: 5,
    colorIndex: 5,
    describeLevel(lv) {
      switch (lv) {
        case 1:
          return t('Spawns 2 spinning geometric satellites around your core.');
        case 2:
          return t('Extra Blade: 3 blades with faster spin and higher damage.');
        case 3:
          return t('4 blades on a wider 78px defensive orbit ring.');
        case 4:
          return t('5 blades with rapid rotation and stronger knockback.');
        default:
          return t('6-blade resonance halo slicing through nearby swarms.');
      }
    },
  },
  {
    id: 'nova',
    name: 'Nova Shockwave',
    shortName: 'Nova',
    category: 'weapon',
    maxLevel: 5,
    colorIndex: 3,
    describeLevel(lv) {
      switch (lv) {
        case 1:
          return t('Periodic expanding ring that damages and pushes enemies.');
        case 2:
          return t('Wider Nova: expands to 148px with +35% shockwave damage.');
        case 3:
          return t('174px blast radius with faster recharge and heavier push.');
        case 4:
          return t('200px octagonal pulse firing every 2.5s.');
        default:
          return t('228px Twin-Echo Nova pulsing twice every 2.0s.');
      }
    },
  },
  {
    id: 'ricochet',
    name: 'Ricochet Beam',
    shortName: 'Ricochet',
    category: 'weapon',
    maxLevel: 5,
    colorIndex: 1,
    describeLevel(lv) {
      switch (lv) {
        case 1:
          return t('Fires a chained vector beam bouncing across 3 enemies.');
        case 2:
          return t('+1 Ricochet bounce (4 targets) and increased beam damage.');
        case 3:
          return t('+1 Ricochet bounce (5 targets) with quicker recharge.');
        case 4:
          return t('+1 Ricochet bounce (6 targets) and longer jump range.');
        default:
          return t('High-voltage beam chaining across 8 targets rapidly.');
      }
    },
  },
  {
    id: 'magnet',
    name: 'XP Magnet',
    shortName: 'Magnet',
    category: 'passive',
    maxLevel: 5,
    colorIndex: 2,
    describeLevel(lv) {
      const radius = Math.round(BASE_PICKUP_RADIUS + lv * 42);
      return t('Expands XP shard pull radius to {n}px with faster attraction.', { n: radius });
    },
  },
  {
    id: 'speed',
    name: 'Thruster Drive',
    shortName: 'Speed',
    category: 'passive',
    maxLevel: 5,
    colorIndex: 6,
    describeLevel(lv) {
      return t('Boosts core movement speed by +{n}% for tighter dodging.', { n: lv * 12 });
    },
  },
  {
    id: 'vitality',
    name: 'Hull Plating',
    shortName: 'Hull+',
    category: 'passive',
    maxLevel: 5,
    colorIndex: 4,
    describeLevel(lv) {
      const maxHp = BASE_MAX_HP + lv * VITALITY_HP_PER_LEVEL;
      return t('+{hp} Max HP ({max}) and instantly restores {heal} HP.', {
        hp: VITALITY_HP_PER_LEVEL,
        max: maxHp,
        heal: VITALITY_HEAL_ON_PICK,
      });
    },
  },
  {
    id: 'haste',
    name: 'Core Overclock',
    shortName: 'Haste',
    category: 'passive',
    maxLevel: 5,
    colorIndex: 7,
    describeLevel(lv) {
      return t('+{n}% weapon fire rate and Orbiting Blade spin speed.', { n: lv * 12 });
    },
  },
];

const UPGRADE_MAP = new Map<UpgradeId, UpgradeDef>(
  UPGRADE_DEFS.map((def) => [def.id, def])
);

export function getUpgradeDef(id: UpgradeId): UpgradeDef {
  const def = UPGRADE_MAP.get(id);
  if (!def) {
    throw new Error(`Unknown upgrade id: ${id}`);
  }
  return def;
}

export function getEvolution(weapon: UpgradeId): EvolutionDef | null {
  return EVOLUTIONS.find((evo) => evo.weapon === weapon) ?? null;
}

/** Evolutions the player can take now */
export function getReadyEvolutions(state: PlayerBuildState): EvolutionDef[] {
  return EVOLUTIONS.filter(
    (evo) =>
      !state.evolved.includes(evo.weapon) &&
      state.levels[evo.weapon] >= getUpgradeDef(evo.weapon).maxLevel &&
      state.levels[evo.passive] >= EVOLVE_PASSIVE_LEVEL
  );
}

/** Says which passive belongs to which weapon, or null when it no longer matters */
export function evolutionHint(state: PlayerBuildState, id: UpgradeId): string | null {
  const evo = EVOLUTIONS.find((e) => e.weapon === id || e.passive === id);
  if (!evo || state.evolved.includes(evo.weapon)) return null;
  const passiveReady = state.levels[evo.passive] >= EVOLVE_PASSIVE_LEVEL;
  if (id === evo.weapon) {
    return passiveReady
      ? t('Evolves after max level')
      : t('Evolves with {name} Lv.{n}', { name: t(getUpgradeDef(evo.passive).name), n: EVOLVE_PASSIVE_LEVEL });
  }
  return passiveReady
    ? null
    : t('Lv.{n} lets {name} evolve', { name: t(getUpgradeDef(evo.weapon).name), n: EVOLVE_PASSIVE_LEVEL });
}

export function createInitialLevels(): UpgradeLevels {
  return {
    pulse: 1,
    blades: 0,
    nova: 0,
    ricochet: 0,
    magnet: 0,
    speed: 0,
    vitality: 0,
    haste: 0,
  };
}

export function computeBuildStats(
  levels: UpgradeLevels,
  evolved: readonly WeaponId[] = []
): PlayerBuildStats {
  const hasteLv = Math.max(0, levels.haste);
  const fireRateMultiplier = 1 + hasteLv * 0.12;

  const pulseLv = Math.max(0, levels.pulse);
  const pulseProjectilesTable = [0, 1, 2, 2, 3, 4];
  const pulseDamageTable = [0, 18, 22, 26, 30, 36];
  const pulseCooldownTable = [99, 0.56, 0.52, 0.44, 0.40, 0.34];
  const pulseSpeedTable = [0, 490, 510, 540, 580, 620];
  const pulsePierceTable = [0, 0, 0, 1, 1, 2];

  const bladesLv = Math.max(0, levels.blades);
  const bladesCountTable = [0, 2, 3, 4, 5, 6];
  const bladesDamageTable = [0, 15, 20, 25, 31, 38];
  const bladesRadiusTable = [0, 64, 68, 78, 84, 92];
  const bladesSpeedTable = [0, 2.5, 2.9, 3.2, 3.6, 4.1];
  const bladesSizeTable = [0, 9, 10, 10.5, 11, 12];

  const novaLv = Math.max(0, levels.nova);
  const novaDamageTable = [0, 26, 35, 45, 56, 68];
  const novaRadiusTable = [0, 118, 148, 174, 200, 228];
  const novaCooldownTable = [99, 4.0, 3.5, 3.0, 2.5, 2.0];
  const novaKnockbackTable = [0, 145, 175, 210, 245, 290];

  const ricoLv = Math.max(0, levels.ricochet);
  const ricoDamageTable = [0, 22, 29, 36, 44, 54];
  const ricoBouncesTable = [0, 2, 3, 4, 5, 7];
  const ricoCooldownTable = [99, 2.35, 2.15, 1.85, 1.65, 1.38];
  const ricoRangeTable = [0, 255, 275, 295, 320, 345];
  const ricoBounceRangeTable = [0, 145, 160, 175, 195, 220];

  const clampIdx = (lv: number, max: number) => Math.min(Math.max(lv, 0), max);
  const pIdx = clampIdx(pulseLv, 5);
  const bIdx = clampIdx(bladesLv, 5);
  const nIdx = clampIdx(novaLv, 5);
  const rIdx = clampIdx(ricoLv, 5);

  return {
    maxHp: BASE_MAX_HP + Math.max(0, levels.vitality) * VITALITY_HP_PER_LEVEL,
    moveSpeed: BASE_MOVE_SPEED * (1 + Math.max(0, levels.speed) * 0.12),
    pickupRadius: BASE_PICKUP_RADIUS + Math.max(0, levels.magnet) * 42,
    fireRateMultiplier,
    pulse: {
      level: pIdx,
      projectiles: pulseProjectilesTable[pIdx],
      damage: pulseDamageTable[pIdx],
      cooldown: pIdx > 0 ? pulseCooldownTable[pIdx] / fireRateMultiplier : 99,
      speed: pulseSpeedTable[pIdx],
      pierce: pulsePierceTable[pIdx],
      range: 340 + pIdx * 18,
      homing: evolved.includes('pulse') ? 5.5 : 0,
    },
    blades: {
      level: bIdx,
      count: bladesCountTable[bIdx],
      damage: bladesDamageTable[bIdx],
      radius: bladesRadiusTable[bIdx],
      angularSpeed: bladesSpeedTable[bIdx] * fireRateMultiplier,
      bladeSize: bladesSizeTable[bIdx],
      outerRadius: evolved.includes('blades') ? 158 : 0,
    },
    nova: {
      level: nIdx,
      damage: novaDamageTable[nIdx],
      radius: novaRadiusTable[nIdx],
      cooldown: nIdx > 0 ? novaCooldownTable[nIdx] / fireRateMultiplier : 99,
      knockback: novaKnockbackTable[nIdx],
      echo: nIdx >= 5,
      fieldTime: evolved.includes('nova') ? 2.5 : 0,
      fieldRadius: 130,
      fieldDamage: 16,
    },
    ricochet: {
      level: rIdx,
      damage: ricoDamageTable[rIdx],
      bounces: evolved.includes('ricochet') ? 14 : ricoBouncesTable[rIdx],
      cooldown: rIdx > 0 ? ricoCooldownTable[rIdx] / fireRateMultiplier : 99,
      range: ricoRangeTable[rIdx],
      bounceRange: ricoBounceRangeTable[rIdx],
      forks: evolved.includes('ricochet') ? 2 : 1,
    },
  };
}

export function createInitialBuildState(): PlayerBuildState {
  const levels = createInitialLevels();
  const stats = computeBuildStats(levels);
  return {
    levels,
    evolved: [],
    stats,
    hp: stats.maxHp,
  };
}

export function getAvailableUpgrades(levels: UpgradeLevels): UpgradeDef[] {
  return UPGRADE_DEFS.filter((def) => (levels[def.id] ?? 0) < def.maxLevel);
}

/**
 * Deals up to `count` cards. Evolutions that are ready always come first, so taking one never
 * waits on luck. `avoid` names the cards a reroll replaces: they only return to fill gaps.
 */
export function dealDraft(
  state: PlayerBuildState,
  count = 3,
  rng: () => number = Math.random,
  avoid: readonly UpgradeId[] = []
): DraftCard[] {
  const cards: DraftCard[] = getReadyEvolutions(state)
    .slice(0, count)
    .map((evolution) => ({ def: getUpgradeDef(evolution.weapon), evolution }));
  // A maxed level takes an upgrade out of the pool
  const pool: UpgradeLevels = { ...state.levels };
  for (const id of avoid) pool[id] = getUpgradeDef(id).maxLevel;
  const fresh = generateUpgradeChoices(pool, count - cards.length, rng);
  const old = getAvailableUpgrades(state.levels).filter((def) => avoid.includes(def.id));
  const upgrades = [...fresh, ...old].slice(0, count - cards.length);
  return [...cards, ...upgrades.map((def) => ({ def, evolution: null }))];
}

/** True if a reroll of this draft would show at least one new card */
export function canReroll(state: PlayerBuildState, cards: readonly DraftCard[]): boolean {
  const shown = cards.filter((card) => !card.evolution).map((card) => card.def.id);
  return (
    shown.length > 0 &&
    getAvailableUpgrades(state.levels).some((def) => !shown.includes(def.id))
  );
}

/**
 * Picks up to `count` distinct valid upgrades that have not reached their maxLevel.
 * Slightly favors unlocking new weapons early so runs quickly feel distinct and dynamic.
 */
export function generateUpgradeChoices(
  levels: UpgradeLevels,
  count = 3,
  rng: () => number = Math.random
): UpgradeDef[] {
  const available = getAvailableUpgrades(levels);
  if (available.length <= count) {
    // Shuffle copy so card order isn't static
    const copy = available.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // Weighted sampling without replacement
  const pool = available.map((def) => {
    const lv = levels[def.id] ?? 0;
    let weight = 1;
    if (def.category === 'weapon') {
      weight = lv === 0 ? 1.55 : 1.25;
    } else {
      weight = lv === 0 ? 1.05 : 0.95;
    }
    return { def, weight };
  });

  const picked: UpgradeDef[] = [];
  for (let k = 0; k < count && pool.length > 0; k++) {
    let totalWeight = 0;
    for (const item of pool) totalWeight += item.weight;
    let roll = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= pool[i].weight;
      if (roll <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(pool[chosenIdx].def);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}

export function applyUpgrade(
  state: PlayerBuildState,
  id: UpgradeId
): PlayerBuildState {
  const def = getUpgradeDef(id);
  const currentLevel = state.levels[id] ?? 0;
  if (currentLevel >= def.maxLevel) {
    return state;
  }

  const nextLevels: UpgradeLevels = {
    ...state.levels,
    [id]: currentLevel + 1,
  };
  const nextStats = computeBuildStats(nextLevels, state.evolved);
  let nextHp = Math.min(state.hp, nextStats.maxHp);
  if (id === 'vitality') {
    nextHp = Math.min(nextStats.maxHp, state.hp + VITALITY_HEAL_ON_PICK);
  }

  return {
    levels: nextLevels,
    evolved: state.evolved,
    stats: nextStats,
    hp: nextHp,
  };
}

export function applyEvolution(state: PlayerBuildState, weapon: WeaponId): PlayerBuildState {
  if (!getReadyEvolutions(state).some((evo) => evo.weapon === weapon)) return state;
  const evolved = [...state.evolved, weapon];
  return { ...state, evolved, stats: computeBuildStats(state.levels, evolved) };
}

/** XP required to advance from `level` to `level + 1`. */
export function xpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(14 + (lv - 1) * 9 + Math.pow(lv - 1, 1.45) * 4);
}
