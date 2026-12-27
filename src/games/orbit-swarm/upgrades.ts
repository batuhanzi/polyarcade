export type UpgradeId =
  | 'pulse'
  | 'blades'
  | 'nova'
  | 'ricochet'
  | 'magnet'
  | 'speed'
  | 'vitality'
  | 'haste';

export type UpgradeCategory = 'weapon' | 'passive';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  shortName: string;
  category: UpgradeCategory;
  maxLevel: number;
  /** Index into ThemePalette.shapes (0..7) */
  colorIndex: number;
  /** Concise description of what reaching `nextLevel` (1..maxLevel) grants */
  describeLevel: (nextLevel: number) => string;
}

export type UpgradeLevels = Record<UpgradeId, number>;

export interface PulseWeaponStats {
  level: number;
  projectiles: number;
  damage: number;
  cooldown: number;
  speed: number;
  pierce: number;
  range: number;
}

export interface BladesWeaponStats {
  level: number;
  count: number;
  damage: number;
  radius: number;
  angularSpeed: number;
  bladeSize: number;
}

export interface NovaWeaponStats {
  level: number;
  damage: number;
  radius: number;
  cooldown: number;
  knockback: number;
  echo: boolean;
}

export interface RicochetWeaponStats {
  level: number;
  damage: number;
  bounces: number;
  cooldown: number;
  range: number;
  bounceRange: number;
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
  stats: PlayerBuildStats;
  hp: number;
}

export const BASE_MAX_HP = 100;
export const BASE_MOVE_SPEED = 225;
export const BASE_PICKUP_RADIUS = 72;
export const VITALITY_HP_PER_LEVEL = 25;
export const VITALITY_HEAL_ON_PICK = 35;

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
          return 'Auto-aims nearest enemy with crisp vector darts.';
        case 2:
          return 'Twin Pulse: fires 2 bolts per volley with +20% damage.';
        case 3:
          return 'Piercing Bolts: +1 pierce and faster fire cadence.';
        case 4:
          return 'Triple Spread: fires 3 bolts per volley with faster velocity.';
        default:
          return 'Quad Barrage: 4 high-damage bolts with double pierce.';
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
          return 'Spawns 2 spinning geometric satellites around your core.';
        case 2:
          return 'Extra Blade: 3 blades with faster spin and higher damage.';
        case 3:
          return '4 blades on a wider 78px defensive orbit ring.';
        case 4:
          return '5 blades with rapid rotation and stronger knockback.';
        default:
          return '6-blade resonance halo slicing through nearby swarms.';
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
          return 'Periodic expanding ring that damages and pushes enemies.';
        case 2:
          return 'Wider Nova: expands to 148px with +35% shockwave damage.';
        case 3:
          return '174px blast radius with faster recharge and heavier push.';
        case 4:
          return '200px octagonal pulse firing every 2.5s.';
        default:
          return '228px Twin-Echo Nova pulsing twice every 2.0s.';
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
          return 'Fires a chained vector beam bouncing across 3 enemies.';
        case 2:
          return '+1 Ricochet bounce (4 targets) and increased beam damage.';
        case 3:
          return '+1 Ricochet bounce (5 targets) with quicker recharge.';
        case 4:
          return '+1 Ricochet bounce (6 targets) and longer jump range.';
        default:
          return 'High-voltage beam chaining across 8 targets rapidly.';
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
      return `Expands XP shard pull radius to ${radius}px with faster attraction.`;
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
      return `Boosts core movement speed by +${lv * 12}% for tighter dodging.`;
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
      return `+${VITALITY_HP_PER_LEVEL} Max HP (${maxHp}) and instantly restores ${VITALITY_HEAL_ON_PICK} HP.`;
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
      return `+${lv * 12}% weapon fire rate and Orbiting Blade spin speed.`;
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

export function computeBuildStats(levels: UpgradeLevels): PlayerBuildStats {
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
    },
    blades: {
      level: bIdx,
      count: bladesCountTable[bIdx],
      damage: bladesDamageTable[bIdx],
      radius: bladesRadiusTable[bIdx],
      angularSpeed: bladesSpeedTable[bIdx] * fireRateMultiplier,
      bladeSize: bladesSizeTable[bIdx],
    },
    nova: {
      level: nIdx,
      damage: novaDamageTable[nIdx],
      radius: novaRadiusTable[nIdx],
      cooldown: nIdx > 0 ? novaCooldownTable[nIdx] / fireRateMultiplier : 99,
      knockback: novaKnockbackTable[nIdx],
      echo: nIdx >= 5,
    },
    ricochet: {
      level: rIdx,
      damage: ricoDamageTable[rIdx],
      bounces: ricoBouncesTable[rIdx],
      cooldown: rIdx > 0 ? ricoCooldownTable[rIdx] / fireRateMultiplier : 99,
      range: ricoRangeTable[rIdx],
      bounceRange: ricoBounceRangeTable[rIdx],
    },
  };
}

export function createInitialBuildState(): PlayerBuildState {
  const levels = createInitialLevels();
  const stats = computeBuildStats(levels);
  return {
    levels,
    stats,
    hp: stats.maxHp,
  };
}

export function getAvailableUpgrades(levels: UpgradeLevels): UpgradeDef[] {
  return UPGRADE_DEFS.filter((def) => (levels[def.id] ?? 0) < def.maxLevel);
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
  const nextStats = computeBuildStats(nextLevels);
  let nextHp = Math.min(state.hp, nextStats.maxHp);
  if (id === 'vitality') {
    nextHp = Math.min(nextStats.maxHp, state.hp + VITALITY_HEAL_ON_PICK);
  }

  return {
    levels: nextLevels,
    stats: nextStats,
    hp: nextHp,
  };
}

/** XP required to advance from `level` to `level + 1`. */
export function xpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(14 + (lv - 1) * 9 + Math.pow(lv - 1, 1.45) * 4);
}
