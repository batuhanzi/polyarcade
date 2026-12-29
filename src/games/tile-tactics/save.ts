import { PERKS, perkOf, type PerkId, type PerkLevels } from './perks';
import {
  GRID_SIZE,
  MAX_CORE_HP,
  type TacticsSnapshot,
  type TacticsState,
  type TileKind,
  type Unit,
} from './tactics';

const SAVE_VERSION = 1;

export const toSave = (state: TacticsState): unknown => ({ v: SAVE_VERSION, state });

const TILES: readonly TileKind[] = ['floor', 'wall', 'pit', 'core'];
const isCount = (n: unknown, min: number, max: number): boolean =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

function isGrid(raw: unknown): raw is TileKind[][] {
  return (
    Array.isArray(raw) &&
    raw.length === GRID_SIZE &&
    raw.every((row) => Array.isArray(row) && row.length === GRID_SIZE && row.every((t) => TILES.includes(t)))
  );
}

function isUnit(raw: unknown): raw is Unit {
  if (!raw || typeof raw !== 'object') return false;
  const u = raw as Unit;
  const t = u.telegraph;
  return (
    typeof u.id === 'string' &&
    typeof u.name === 'string' &&
    isCount(u.x, 0, GRID_SIZE - 1) &&
    isCount(u.y, 0, GRID_SIZE - 1) &&
    isCount(u.hp, 1, 999) &&
    isCount(u.maxHp, u.hp, 999) &&
    isCount(u.moveRange, 1, 9) &&
    [u.shielded, u.moved, u.acted].every((b) => typeof b === 'boolean') &&
    (u.team === 'warden'
      ? ['striker', 'aegis', 'shifter'].includes(u.role as string)
      : u.team === 'enemy' && ['dart', 'lancer', 'sniper', 'brute'].includes(u.archetype as string)) &&
    (t === null ||
      (typeof t === 'object' &&
        isCount(t.dx, -1, 1) &&
        isCount(t.dy, -1, 1) &&
        isCount(t.range, 1, 9) &&
        isCount(t.damage, 1, 9)))
  );
}

function isBoard(raw: unknown): raw is TacticsSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as TacticsSnapshot;
  return (
    isGrid(s.grid) &&
    Array.isArray(s.units) &&
    s.units.every(isUnit) &&
    s.units.some((u) => u.team === 'warden') &&
    new Set(s.units.map((u) => u.id)).size === s.units.length &&
    new Set(s.units.map((u) => `${u.x},${u.y}`)).size === s.units.length &&
    isCount(s.wave, 1, 1e6) &&
    isCount(s.wavesCleared, 0, 1e6) &&
    isCount(s.turn, 1, 1e6) &&
    isCount(s.coreHp, 1, 99) &&
    isCount(s.nextEnemySeq, 1, 1e6)
  );
}

/** The saved run, or null if there is none or it is damaged */
export function readSave(raw: unknown): TacticsState | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, state } = raw as { v?: unknown; state?: TacticsState };
  if (v !== SAVE_VERSION || !isBoard(state) || !isBoard(state.turnStartSnapshot)) return null;

  const { phase, perks, offers, undoRemaining, maxCoreHp } = state;
  if (!perks || typeof perks !== 'object' || !Array.isArray(offers)) return null;
  const isPerk = (id: unknown): id is PerkId => PERKS.some((p) => p.id === id);
  const levels = Object.entries(perks as PerkLevels);
  if (!levels.every(([id, n]) => isPerk(id) && isCount(n, 0, perkOf(id).max))) return null;
  if (!offers.every(isPerk)) return null;
  if (maxCoreHp !== MAX_CORE_HP + (perks['core-plating'] ?? 0) || state.coreHp > maxCoreHp) return null;
  if (!isCount(undoRemaining, 0, 9)) return null;

  const hasEnemies = state.units.some((u) => u.team === 'enemy');
  if (phase === 'player-turn' ? !hasEnemies : phase !== 'wave-clear' || hasEnemies) return null;
  return state;
}
