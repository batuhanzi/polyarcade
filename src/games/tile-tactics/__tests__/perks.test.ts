import { describe, expect, it } from 'vitest';
import { PERKS, rollPerks, type PerkId, type PerkLevels } from '../perks';
import { readSave, toSave } from '../save';
import {
  advanceToNextWave,
  createInitialGame,
  createWaveState,
  executeAbility,
  getLivingUnits,
  offerPerks,
  resolveEnemyTurn,
  type TacticsState,
  type Unit,
} from '../tactics';
import { playRun } from './bot';

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** An empty board with one Warden at (1,2) and enemies in the row beside it */
function arena(role: 'striker' | 'aegis' | 'shifter', perks: PerkLevels, enemyXs: number[]): TacticsState {
  const state = createWaveState(1, 3, 0, perks);
  state.grid = state.grid.map((row) => row.map(() => 'floor'));
  const warden = state.units.find((u) => u.role === role)!;
  Object.assign(warden, { x: 1, y: 2 });
  const foe = state.units.find((u) => u.team === 'enemy')!;
  const enemies = enemyXs.map((x, i): Unit => ({ ...foe, id: `e${i}`, x, y: 2, hp: 9, maxHp: 9 }));
  state.units = [warden, ...enemies, { ...foe, id: 'far', x: 4, y: 0 }];
  return state;
}
const hpOf = (state: TacticsState, id: string): number => state.units.find((u) => u.id === id)!.hp;

describe('Tile Tactics upgrades', () => {
  it('offers three different upgrades that are not used up', () => {
    const rng = seeded(1);
    for (let i = 0; i < 200; i++) {
      const offers = rollPerks({ 'heavy-strike': 2 }, false, rng);
      expect(new Set(offers).size).toBe(3);
      expect(offers).not.toContain('heavy-strike');
      expect(offers).not.toContain('core-repair');
    }
    const all = Object.fromEntries(PERKS.map((p) => [p.id, p.max])) as PerkLevels;
    expect(rollPerks({ ...all, 'core-repair': 5 }, false, rng)).toEqual([]);
    expect(rollPerks(all, true, rng).length).toBeLessThanOrEqual(1);
  });

  it('applies the ones that change the next wave', () => {
    const before = createInitialGame(seeded(2));
    before.coreHp = 1;
    const take = (perk: PerkId | null): TacticsState => advanceToNextWave(before, perk, seeded(3));
    expect(take(null)).toMatchObject({ wave: 2, coreHp: 1, maxCoreHp: 3, undoRemaining: 1 });
    expect(take('core-repair')).toMatchObject({ coreHp: 2, maxCoreHp: 3, perks: {} });
    expect(take('core-plating')).toMatchObject({ coreHp: 2, maxCoreHp: 4 });
    expect(take('second-thoughts').undoRemaining).toBe(2);
    const wardens = (perk: PerkId | null): Unit[] => getLivingUnits(take(perk), 'warden');
    expect(wardens(null).map((w) => [w.hp, w.moveRange, w.shielded])).toEqual(
      Array(3).fill([3, 2, false])
    );
    expect(wardens('toughness').every((w) => w.hp === 4 && w.maxHp === 4)).toBe(true);
    expect(wardens('long-stride').every((w) => w.moveRange === 3)).toBe(true);
    expect(wardens('opening-guard').every((w) => w.shielded)).toBe(true);
    expect(before.perks).toEqual({});
  });

  it('applies the ones that change a hit, and the badge tells the real damage', () => {
    const strike = arena('striker', { 'heavy-strike': 2 }, [2]);
    expect(executeAbility(strike, 'warden-striker', 2, 2)?.summaryBadge).toBe('PUSH · HIT -3');
    expect(hpOf(strike, 'e0')).toBe(6);

    const crash = arena('aegis', { 'spiked-walls': 1 }, [2, 3]);
    executeAbility(crash, 'warden-aegis', 2, 2);
    expect([hpOf(crash, 'e0'), hpOf(crash, 'e1')]).toEqual([7, 7]);

    const swap = arena('shifter', { 'blade-swap': 2 }, [3]);
    expect(executeAbility(swap, 'warden-shifter', 3, 2)?.summaryBadge).toBe('SWAP · HIT -2');
    expect(hpOf(swap, 'e0')).toBe(7);
  });

  it('clears the wave when a swap defeats the last enemy', () => {
    const state = arena('shifter', { 'blade-swap': 2 }, [3]);
    state.units = state.units.filter((u) => u.id !== 'far');
    state.units.find((u) => u.id === 'e0')!.hp = 2;
    expect(executeAbility(state, 'warden-shifter', 3, 2)?.summaryBadge).toBe('SWAP KO!');
    expect(state).toMatchObject({ phase: 'wave-clear', wavesCleared: 1 });
  });
});

describe('Tile Tactics balance', () => {
  it('lets a simple player get somewhere, and upgrades help', () => {
    const median = (takesPerks: boolean): number => {
      const runs = Array.from({ length: 41 }, (_, i) => playRun(seeded(i + 1), takesPerks, 25));
      return runs.sort((a, b) => a - b)[20];
    };
    const without = median(false);
    expect(without).toBeGreaterThanOrEqual(2);
    expect(median(true)).toBeGreaterThan(without);
  }, 30_000);
});

describe('Tile Tactics save', () => {
  const roundTrip = (state: TacticsState): TacticsState | null =>
    readSave(JSON.parse(JSON.stringify(toSave(state))));

  it('restores a run in every phase it can be left in', () => {
    const played = createWaveState(5, 4, 4, { 'core-plating': 1, toughness: 2 });
    expect(roundTrip(played)).toEqual(played);
    resolveEnemyTurn(played);
    if (played.phase === 'player-turn') expect(roundTrip(played)).toEqual(played);

    const state = createWaveState(5, 2, 4, { 'core-plating': 1 });

    state.units = state.units.filter((u) => u.team === 'warden');
    state.phase = 'wave-clear';
    offerPerks(state);
    expect(roundTrip(state)).toEqual(state);
  });

  it('drops a damaged one', () => {
    const damage: ((s: TacticsState) => void)[] = [
      (s) => (s.grid = [] as TacticsState['grid']),
      (s) => (s.units[0].x = 9),
      (s) => (s.units[0].hp = -1),
      (s) => (s.units[1].id = s.units[0].id),
      (s) => (s.coreHp = 50),
      (s) => (s.phase = 'enemy-turn'),
      (s) => (s.phase = 'wave-clear'),
      (s) => (s.perks = { nope: 1 } as PerkLevels),
      (s) => (s.perks = { toughness: 9 }),
      (s) => (s.offers = ['nope' as PerkId]),
      (s) => (s.turnStartSnapshot = null),
      (s) => (s.wave = Number.NaN),
    ];
    for (const change of damage) {
      const state = createWaveState(3);
      change(state);
      expect(roundTrip(state), change.toString()).toBeNull();
    }
    for (const raw of [null, 7, {}, { v: 2, state: createWaveState(1) }]) expect(readSave(raw)).toBeNull();
  });
});
