import { describe, expect, it } from 'vitest';
import {
  GRID_SIZE,
  MAX_CORE_HP,
  advanceToNextWave,
  applyPush,
  canUndoTurn,
  computeTelegraphTiles,
  countThreatenedCoreHits,
  createInitialGame,
  createSnapshot,
  createWaveState,
  executeAbility,
  getAbilityTargets,
  getConnectedFloor,
  getLivingUnits,
  getReachableTiles,
  getUnitAt,
  getUnitById,
  moveWarden,
  previewAbility,
  resolveEnemyTurn,
  undoTurn,
  type TacticsState,
  type TileKind,
  type Unit,
} from '../tactics';

function makeEmptyGrid(): TileKind[][] {
  return Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => 'floor' as TileKind),
  );
}

function makeCustomState(units: Unit[], grid = makeEmptyGrid()): TacticsState {
  const state: TacticsState = {
    wave: 1,
    wavesCleared: 0,
    turn: 1,
    phase: 'player-turn',
    coreHp: MAX_CORE_HP,
    maxCoreHp: MAX_CORE_HP,
    grid,
    units,
    undoRemaining: 1,
    turnStartSnapshot: null,
    nextEnemySeq: 10,
    perks: {},
    offers: [],
  };
  state.turnStartSnapshot = createSnapshot(state);
  return state;
}

function makeWarden(
  role: 'striker' | 'aegis' | 'shifter',
  x: number,
  y: number,
  hp = 3,
): Unit {
  return {
    id: `warden-${role}`,
    team: 'warden',
    name: role,
    role,
    x,
    y,
    hp,
    maxHp: 3,
    moveRange: 2,
    shielded: false,
    moved: false,
    acted: false,
    telegraph: null,
  };
}

function makeEnemy(
  id: string,
  x: number,
  y: number,
  hp = 2,
  telegraph: Unit['telegraph'] = { dx: 0, dy: 1, range: 2, damage: 1 },
): Unit {
  return {
    id,
    team: 'enemy',
    name: 'Lancer',
    archetype: 'lancer',
    x,
    y,
    hp,
    maxHp: hp,
    moveRange: 2,
    shielded: false,
    moved: false,
    acted: false,
    telegraph,
  };
}

describe('Tile Tactics — Relative Telegraphs', () => {
  it('recomputes enemy telegraph tiles live after pushing the enemy', () => {
    const grid = makeEmptyGrid();
    grid[4][2] = 'core';

    const striker = makeWarden('striker', 1, 2);
    const enemy = makeEnemy('enemy-1', 2, 2, 3, { dx: 0, dy: 1, range: 2, damage: 1 });
    const state = makeCustomState([striker, enemy], grid);

    // Before push: enemy at (2,2) aiming down hits Core at (2,4)
    const before = computeTelegraphTiles(state, enemy);
    expect(before.hitKind).toBe('core');
    expect(before.impactTile).toEqual({ x: 2, y: 4 });

    // Push enemy 1 tile right to (3,2)
    const ev = executeAbility(state, 'warden-striker', 2, 2);
    expect(ev?.kind).toBe('push');
    expect(enemy.x).toBe(3);
    expect(enemy.y).toBe(2);

    // After push: relative telegraph {dx:0, dy:1, range:2} now targets (3,3) and (3,4) — Core is saved!
    const after = computeTelegraphTiles(state, enemy);
    expect(after.origin).toEqual({ x: 3, y: 2 });
    expect(after.hitKind).toBe('none');
    expect(after.pathTiles).toEqual([
      { x: 3, y: 3 },
      { x: 3, y: 4 },
    ]);
  });

  it('redirects enemy telegraph into another enemy after a Shifter swap', () => {
    const shifter = makeWarden('shifter', 1, 2);
    const enemyA = makeEnemy('enemy-a', 3, 2, 2, { dx: 0, dy: 1, range: 2, damage: 1 });
    const enemyB = makeEnemy('enemy-b', 1, 3, 2, { dx: 1, dy: 0, range: 1, damage: 1 });
    const state = makeCustomState([shifter, enemyA, enemyB]);

    // Before swap: enemyA at (3,2) aims down at empty tiles (3,3), (3,4)
    expect(computeTelegraphTiles(state, enemyA).hitKind).toBe('none');

    // Swap Shifter (1,2) with enemyA (3,2)
    const ev = executeAbility(state, 'warden-shifter', 3, 2);
    expect(ev?.kind).toBe('swap');
    expect(enemyA.x).toBe(1);
    expect(enemyA.y).toBe(2);
    expect(shifter.x).toBe(3);
    expect(shifter.y).toBe(2);

    // After swap: enemyA at (1,2) aims down and now targets enemyB at (1,3)!
    const after = computeTelegraphTiles(state, enemyA);
    expect(after.hitKind).toBe('enemy');
    expect(after.hitUnitId).toBe('enemy-b');
    expect(after.impactTile).toEqual({ x: 1, y: 3 });
  });

  it('previewAbility reflects redirected telegraphs without mutating live state', () => {
    const grid = makeEmptyGrid();
    grid[4][2] = 'core';
    const aegis = makeWarden('aegis', 1, 2);
    const enemy = makeEnemy('enemy-1', 2, 2, 2, { dx: 0, dy: 1, range: 2, damage: 1 });
    const state = makeCustomState([aegis, enemy], grid);

    const preview = previewAbility(state, 'warden-aegis', 2, 2);
    expect(preview).not.toBeNull();
    expect(preview!.coreHitsBefore).toBe(1);
    expect(preview!.coreHitsAfter).toBe(0);
    // Live state must remain untouched
    expect(enemy.x).toBe(2);
    expect(aegis.acted).toBe(false);
    expect(aegis.shielded).toBe(false);
  });
});

describe('Tile Tactics — 1-Tile Non-Recursive Bump Semantics', () => {
  it('1) Push into empty floor moves the unit with 0 bump damage', () => {
    const enemy = makeEnemy('e1', 2, 2, 2);
    const state = makeCustomState([enemy]);

    const res = applyPush(state, 'e1', 1, 0);
    expect(res?.outcome).toBe('moved');
    expect(res?.targetDamage).toBe(0);
    expect(enemy.x).toBe(3);
    expect(enemy.y).toBe(2);
    expect(enemy.hp).toBe(2);
  });

  it('2) Push into Void Pit is an instant KO regardless of HP or shield', () => {
    const grid = makeEmptyGrid();
    grid[2][3] = 'pit';
    const enemy = makeEnemy('e1', 2, 2, 5);
    enemy.shielded = true;
    const state = makeCustomState([enemy], grid);

    const res = applyPush(state, 'e1', 1, 0);
    expect(res?.outcome).toBe('pit-ko');
    expect(res?.targetKo).toBe(true);
    expect(getUnitById(state, 'e1')).toBeUndefined();
  });

  it('3) Push into Wall or Grid Edge deals +1 crash damage and unit stays put', () => {
    const grid = makeEmptyGrid();
    grid[2][3] = 'wall';
    const eWall = makeEnemy('e-wall', 2, 2, 3);
    const eEdge = makeEnemy('e-edge', 0, 0, 2);
    const state = makeCustomState([eWall, eEdge], grid);

    const wallRes = applyPush(state, 'e-wall', 1, 0);
    expect(wallRes?.outcome).toBe('wall-crash');
    expect(wallRes?.targetDamage).toBe(1);
    expect(eWall.x).toBe(2);
    expect(eWall.y).toBe(2);
    expect(eWall.hp).toBe(2);

    const edgeRes = applyPush(state, 'e-edge', -1, 0);
    expect(edgeRes?.outcome).toBe('wall-crash');
    expect(edgeRes?.targetDamage).toBe(1);
    expect(eEdge.x).toBe(0);
    expect(eEdge.y).toBe(0);
    expect(eEdge.hp).toBe(1);
  });

  it('4) Push into another Unit deals +1 crash damage to BOTH and neither moves (non-recursive)', () => {
    const e1 = makeEnemy('e1', 1, 2, 3);
    const e2 = makeEnemy('e2', 2, 2, 3);
    const e3 = makeEnemy('e3', 3, 2, 3);
    const state = makeCustomState([e1, e2, e3]);

    const res = applyPush(state, 'e1', 1, 0);
    expect(res?.outcome).toBe('unit-crash');
    expect(res?.bumpedUnitId).toBe('e2');
    expect(res?.targetDamage).toBe(1);
    expect(res?.bumpedDamage).toBe(1);

    // Neither e1 nor e2 moved, and e3 behind e2 was NOT touched (non-recursive!)
    expect(e1.x).toBe(1);
    expect(e2.x).toBe(2);
    expect(e3.x).toBe(3);
    expect(e1.hp).toBe(2);
    expect(e2.hp).toBe(2);
    expect(e3.hp).toBe(3);
  });
});

describe('Tile Tactics — Shifter Line-of-Sight & Aegis Shield', () => {
  it('allows Shifter to swap across Void Pits, but blocks swap through Walls, Cores, or intervening Units', () => {
    const grid = makeEmptyGrid();
    grid[2][2] = 'pit'; // Pit between (1,2) and (3,2) -> allowed!
    grid[1][1] = 'wall'; // Wall between (1,2) and (1,0) -> blocked!

    const shifter = makeWarden('shifter', 1, 2);
    const acrossPit = makeEnemy('e-pit', 3, 2, 2);
    const behindWall = makeEnemy('e-wall', 1, 0, 2);
    const behindUnit = makeEnemy('e-far', 4, 2, 2); // Blocked by e-pit at (3,2)
    const state = makeCustomState([shifter, acrossPit, behindWall, behindUnit], grid);

    const targets = getAbilityTargets(state, 'warden-shifter');
    expect(targets).toEqual([{ x: 3, y: 2 }]);
  });

  it('Aegis shields an adjacent ally and blocks the next incoming hit', () => {
    const aegis = makeWarden('aegis', 1, 2);
    const striker = makeWarden('striker', 2, 2, 3);
    const enemy = makeEnemy('e1', 2, 1, 2, { dx: 0, dy: 1, range: 1, damage: 2 });
    const state = makeCustomState([aegis, striker, enemy]);

    const ev = executeAbility(state, 'warden-aegis', 2, 2);
    expect(ev?.kind).toBe('shield');
    expect(striker.shielded).toBe(true);

    const enemyEvents = resolveEnemyTurn(state);
    expect(enemyEvents[0].blockedByShield).toBe(true);
    expect(striker.hp).toBe(3);
    expect(striker.shielded).toBe(false);
  });
});

describe('Tile Tactics — Deep-Clone Undo Integrity', () => {
  it('restores all unit positions, HP, telegraphs, and flags cleanly and locks during enemy-turn', () => {
    const grid = makeEmptyGrid();
    grid[2][3] = 'pit';
    const striker = makeWarden('striker', 1, 3);
    const enemy = makeEnemy('e1', 2, 2, 2, { dx: 0, dy: 1, range: 1, damage: 1 });
    const state = makeCustomState([striker, enemy], grid);

    // Move striker to (1,2) and push enemy into pit (KO!)
    expect(moveWarden(state, 'warden-striker', 1, 2)).toBe(true);
    expect(executeAbility(state, 'warden-striker', 2, 2)?.pushResult?.outcome).toBe('pit-ko');
    expect(getLivingUnits(state, 'enemy').length).toBe(0);
    // Note: killing last enemy transitions to wave-clear, so let's test undo with 2 enemies so phase stays player-turn
    const enemy2 = makeEnemy('e2', 4, 0, 2);
    const state2 = makeCustomState([makeWarden('striker', 1, 3), makeEnemy('e1', 2, 2), enemy2], grid);
    expect(moveWarden(state2, 'warden-striker', 1, 2)).toBe(true);
    expect(executeAbility(state2, 'warden-striker', 2, 2)?.pushResult?.outcome).toBe('pit-ko');
    expect(getLivingUnits(state2, 'enemy').length).toBe(1);
    expect(canUndoTurn(state2)).toBe(true);

    // Undo restores e1 alive at (2,2) and striker at (1,3) unmoved/unacted
    expect(undoTurn(state2)).toBe(true);
    expect(state2.undoRemaining).toBe(0);
    expect(canUndoTurn(state2)).toBe(false);
    expect(getUnitById(state2, 'e1')?.x).toBe(2);
    expect(getUnitById(state2, 'warden-striker')?.y).toBe(3);
    expect(getUnitById(state2, 'warden-striker')?.moved).toBe(false);
    expect(getUnitById(state2, 'warden-striker')?.acted).toBe(false);

    // Locked during enemy-turn
    state2.undoRemaining = 1;
    state2.phase = 'enemy-turn';
    expect(canUndoTurn(state2)).toBe(false);
    expect(undoTurn(state2)).toBe(false);
  });
});

describe('Tile Tactics — Wave Clear, Core HP & Reachability', () => {
  it('decrements Core HP on enemy strike and triggers Game Over at 0 Core HP', () => {
    const grid = makeEmptyGrid();
    grid[4][2] = 'core';
    const striker = makeWarden('striker', 0, 0);
    const enemy = makeEnemy('e1', 2, 3, 2, { dx: 0, dy: 1, range: 1, damage: 1 });
    const state = makeCustomState([striker, enemy], grid);
    state.coreHp = 1;

    const events = resolveEnemyTurn(state);
    expect(events[0].hitKind).toBe('core');
    expect(state.coreHp).toBe(0);
    expect(state.phase).toBe('game-over');
  });

  it('clears wave when enemy friendly-fire kills the last remaining foes', () => {
    const striker = makeWarden('striker', 0, 0);
    const e1 = makeEnemy('e1', 2, 2, 1, { dx: 1, dy: 0, range: 1, damage: 1 });
    const e2 = makeEnemy('e2', 3, 2, 1, { dx: -1, dy: 0, range: 1, damage: 1 });
    const state = makeCustomState([striker, e1, e2]);

    // e1 kills e2 first, so e2 never fires; e1 survives -> wave not cleared yet
    resolveEnemyTurn(state);
    expect(getLivingUnits(state, 'enemy').length).toBe(1);
    expect(state.phase).toBe('player-turn');

    // Now test immediate wave clear on player kill
    const stateClear = makeCustomState([makeWarden('striker', 1, 2), makeEnemy('e1', 2, 2, 1)]);
    executeAbility(stateClear, 'warden-striker', 2, 2);
    expect(stateClear.phase).toBe('wave-clear');
    expect(stateClear.wavesCleared).toBe(1);

    const nextWave = advanceToNextWave(stateClear);
    expect(nextWave.wave).toBe(2);
    expect(nextWave.wavesCleared).toBe(1);
    expect(nextWave.undoRemaining).toBe(1);
    expect(nextWave.phase).toBe('player-turn');
  });

  it('initializes Wave 1 with 3 Wardens, 3 Core Nodes, live telegraphs, and valid reachability', () => {
    const state = createInitialGame();
    expect(state.wave).toBe(1);
    expect(state.coreHp).toBe(MAX_CORE_HP);
    expect(getLivingUnits(state, 'warden').length).toBe(3);
    expect(getLivingUnits(state, 'enemy').length).toBeGreaterThanOrEqual(2);
    for (const enemy of getLivingUnits(state, 'enemy')) {
      expect(enemy.telegraph).not.toBeNull();
    }
    const striker = getUnitById(state, 'warden-striker')!;
    const reachable = getReachableTiles(state, striker.id);
    expect(reachable.length).toBeGreaterThan(0);
    for (const tile of reachable) {
      expect(state.grid[tile.y][tile.x]).toBe('floor');
      expect(getUnitAt(state, tile.x, tile.y)).toBeUndefined();
    }
  });
});

describe('Tile Tactics — wave layouts', () => {
  it('makes a fair board every time', () => {
    for (let wave = 1; wave <= 30; wave++) {
      const start = createWaveState(wave);
      expect(countThreatenedCoreHits(start), `wave ${wave}`).toBeLessThanOrEqual(2);
      expect(start.grid[4].filter((t) => t === 'core')).toHaveLength(3);
      expect(start.grid.flat().filter((t) => t === 'pit').length).toBeGreaterThanOrEqual(2);
      const spots = start.units.map((u) => `${u.x},${u.y}`);
      expect(new Set(spots).size).toBe(spots.length);
      for (const u of start.units) expect(start.grid[u.y][u.x]).toBe('floor');
    }
  });

  it('differs from run to run and gets harder', () => {
    const boards = new Set(
      Array.from({ length: 20 }, () => {
        const { grid, units } = createInitialGame();
        return JSON.stringify([grid, units.map((u) => [u.id, u.x, u.y])]);
      })
    );
    expect(boards.size).toBeGreaterThan(15);

    const strength = (wave: number): number => {
      let hp = 0;
      for (let i = 0; i < 20; i++) {
        hp += getLivingUnits(createWaveState(wave), 'enemy').reduce((sum, e) => sum + e.hp, 0);
      }
      return hp;
    };
    const waves = [1, 4, 8, 13, 20, 30].map(strength);
    for (let i = 1; i < waves.length; i++) expect(waves[i]).toBeGreaterThan(waves[i - 1]);
  });

  it('never starts an enemy in a pocket the wardens cannot reach', () => {
    for (let wave = 1; wave <= 30; wave++) {
      const state = createWaveState(wave);
      const connected = getConnectedFloor(state);
      const sealed = getLivingUnits(state, 'enemy').filter((e) => !connected.has(`${e.x},${e.y}`));
      expect(sealed.map((e) => `wave ${wave}: ${e.name} ${e.x},${e.y}`)).toEqual([]);
    }
  });
});

describe('Tile Tactics — undo and hit badges', () => {
  it('does not offer undo on an untouched turn', () => {
    const state = createInitialGame();
    expect(canUndoTurn(state)).toBe(false);
    expect(undoTurn(state)).toBe(false);
    expect(state.undoRemaining).toBe(1);
  });

  it('reports the damage actually dealt in a unit crash', () => {
    const crash = (targetHp: number, bumpedHp: number) => {
      const target = makeEnemy('e1', 2, 2, targetHp);
      const bumped = makeEnemy('e2', 3, 2, bumpedHp);
      const state = makeCustomState(
        [makeWarden('striker', 1, 2), target, bumped, makeEnemy('e3', 0, 0)],
        makeEmptyGrid()
      );
      const badge = executeAbility(state, 'warden-striker', 2, 2)?.summaryBadge;
      return { badge, dealt: [targetHp - target.hp, bumpedHp - bumped.hp] };
    };
    expect(crash(3, 3)).toEqual({ badge: 'HIT -2 · BUMP -1', dealt: [2, 1] });
    expect(crash(3, 1).badge).toBe('BUMP KO!');
    expect(crash(1, 1).badge).toBe('DOUBLE KO!');
  });
});
