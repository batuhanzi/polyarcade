import type { EnemyArchetype, GridPos, TileKind } from './tactics';

const SIZE = 5;

export interface WaveEnemy extends GridPos {
  archetype: EnemyArchetype;
  /** Health on top of the usual amount for its kind */
  extraHp: number;
}

export interface WaveLayout {
  grid: TileKind[][];
  wardens: GridPos[];
  enemies: WaveEnemy[];
}

/** What an enemy counts for in a wave's strength, and the first wave it can appear in */
const KINDS: readonly { archetype: EnemyArchetype; cost: number; from: number }[] = [
  { archetype: 'dart', cost: 1, from: 1 },
  { archetype: 'lancer', cost: 2, from: 2 },
  { archetype: 'sniper', cost: 2, from: 3 },
  { archetype: 'brute', cost: 3, from: 4 },
];

/** Most enemies on the small board: 5 at first, up to 7 late in a run */
export const maxEnemies = (wave: number): number => Math.min(7, 5 + Math.floor(wave / 9));
/** One extra health counts as this many points of strength */
const HP_COST = 1.5;

/** Grows faster and faster, because the player's upgrades add up too */
export const waveStrength = (wave: number): number => 1.2 + 0.8 * wave + 0.24 * wave * wave;

const pick = <T>(items: readonly T[], rng: () => number): T =>
  items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

export function pickEnemies(
  wave: number,
  rng: () => number
): { archetype: EnemyArchetype; extraHp: number }[] {
  let left = waveStrength(wave);
  const count = wave === 1 ? 2 : Math.min(maxEnemies(wave), 2 + Math.ceil(wave / 2));
  const enemies: { archetype: EnemyArchetype; extraHp: number }[] = [];
  while (enemies.length < 2 || (enemies.length < count && left >= 1)) {
    const kinds = KINDS.filter((k) => k.from <= wave && k.cost <= Math.max(1, left));
    const kind = pick(kinds, rng);
    enemies.push({ archetype: kind.archetype, extraHp: 0 });
    left -= kind.cost;
  }
  // Late waves have no room for more enemies, so they get tougher ones
  while (left >= HP_COST) {
    pick(enemies, rng).extraHp++;
    left -= HP_COST;
  }
  return enemies;
}

function allConnected(grid: TileKind[][], start: GridPos): boolean {
  const seen = new Set<number>([start.y * SIZE + start.x]);
  const queue = [start];
  for (const { x, y } of queue) {
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (grid[ny]?.[nx] !== 'floor' || seen.has(ny * SIZE + nx)) continue;
      seen.add(ny * SIZE + nx);
      queue.push({ x: nx, y: ny });
    }
  }
  return seen.size === grid.flat().filter((t) => t === 'floor').length;
}

/** One random try at a board. Null if some floor is cut off or something does not fit. */
function tryLayout(wave: number, rng: () => number): WaveLayout | null {
  const grid: TileKind[][] = Array.from({ length: SIZE }, () => Array<TileKind>(SIZE).fill('floor'));
  for (const x of [0, 2, 4]) grid[4][x] = 'core';

  const cells = (rows: readonly number[]): GridPos[] =>
    rows.flatMap((y) =>
      grid[y].flatMap((tile, x) => (tile === 'floor' ? [{ x, y }] : []))
    );
  const place = (kind: TileKind, count: number, rows: readonly number[]): void => {
    for (let i = 0; i < count; i++) {
      const at = pick(cells(rows), rng);
      grid[at.y][at.x] = kind;
    }
  };
  place('pit', rng() < 0.5 ? 2 : 3, [0, 1, 2]);
  place('wall', rng() < 0.5 ? 1 : 2, [0, 1, 2, 3]);

  const row = cells([3]);
  if (row.length < 4) return null;
  const wardens: GridPos[] = [];
  while (wardens.length < 3) {
    wardens.push(row.splice(Math.floor(rng() * row.length), 1)[0]);
  }
  if (!allConnected(grid, wardens[0])) return null;

  // Not right next to a Warden, so the first turn always leaves room to act
  const free = cells([0, 1, 2]).filter((c) =>
    wardens.every((w) => Math.abs(w.x - c.x) + Math.abs(w.y - c.y) > 1)
  );
  const enemies: WaveEnemy[] = [];
  for (const enemy of pickEnemies(wave, rng)) {
    if (free.length === 0) return null;
    const at = free.splice(Math.floor(rng() * free.length), 1)[0];
    enemies.push({ ...enemy, ...at });
  }
  return { grid, wardens, enemies };
}

/** A new board for this wave. `accept` can refuse one, for example if it starts unfairly. */
export function createLayout(
  wave: number,
  rng: () => number,
  accept: (layout: WaveLayout) => boolean
): WaveLayout {
  let last: WaveLayout | null = null;
  for (let i = 0; i < 300; i++) {
    const layout = tryLayout(wave, rng);
    if (!layout) continue;
    last = layout;
    if (accept(layout)) return layout;
  }
  if (!last) throw new Error('No board could be made');
  return last;
}
