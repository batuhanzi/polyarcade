export const GRID_SIZE = 5;
export const MAX_CORE_HP = 3;

export type TileKind = 'floor' | 'wall' | 'pit' | 'core';
export type Team = 'warden' | 'enemy';
export type WardenRole = 'striker' | 'aegis' | 'shifter';
export type EnemyArchetype = 'dart' | 'lancer' | 'sniper' | 'brute';
export type TurnPhase = 'player-turn' | 'enemy-turn' | 'wave-clear' | 'game-over';

export interface GridPos {
  x: number;
  y: number;
}

export interface RelativeTelegraph {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  range: number;
  damage: number;
}

export interface Unit {
  id: string;
  team: Team;
  name: string;
  role?: WardenRole;
  archetype?: EnemyArchetype;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  moveRange: number;
  shielded: boolean;
  moved: boolean;
  acted: boolean;
  telegraph: RelativeTelegraph | null;
}

export interface TelegraphResult {
  enemyId: string;
  origin: GridPos;
  dx: number;
  dy: number;
  damage: number;
  pathTiles: GridPos[];
  impactTile: GridPos | null;
  hitKind: 'none' | 'wall' | 'core' | 'warden' | 'enemy';
  hitUnitId: string | null;
}

export type BumpOutcome = 'moved' | 'pit-ko' | 'wall-crash' | 'unit-crash';

export interface PushResult {
  outcome: BumpOutcome;
  from: GridPos;
  to: GridPos;
  targetId: string;
  bumpedUnitId: string | null;
  targetDamage: number;
  bumpedDamage: number;
  targetKo: boolean;
  bumpedKo: boolean;
}

export interface AbilityEvent {
  kind: 'push' | 'shield' | 'swap';
  actorId: string;
  targetId: string;
  pushResult?: PushResult;
  strikeDamage?: number;
  shieldedUnitIds?: string[];
  swapFrom?: GridPos;
  swapTo?: GridPos;
  summaryBadge: string;
}

export interface EnemyActionEvent {
  enemyId: string;
  origin: GridPos;
  pathTiles: GridPos[];
  impactTile: GridPos | null;
  hitKind: 'none' | 'wall' | 'core' | 'warden' | 'enemy';
  hitUnitId: string | null;
  damage: number;
  blockedByShield: boolean;
  targetKo: boolean;
}

export interface AbilityPreview {
  valid: boolean;
  kind: 'push' | 'shield' | 'swap';
  targetId: string;
  summaryBadge: string;
  bumpOutcome?: BumpOutcome;
  pushResult?: PushResult;
  coreHitsBefore: number;
  coreHitsAfter: number;
  resultingState: TacticsState;
}

export interface TacticsState {
  wave: number;
  wavesCleared: number;
  turn: number;
  phase: TurnPhase;
  coreHp: number;
  maxCoreHp: number;
  grid: TileKind[][];
  units: Unit[];
  undoRemaining: number;
  turnStartSnapshot: TacticsSnapshot | null;
  nextEnemySeq: number;
}

export interface TacticsSnapshot {
  wave: number;
  wavesCleared: number;
  turn: number;
  coreHp: number;
  grid: TileKind[][];
  units: Unit[];
  nextEnemySeq: number;
}

const ORTHO_DIRS: readonly { dx: -1 | 0 | 1; dy: -1 | 0 | 1 }[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}

export function manhattan(a: GridPos, b: GridPos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function cloneUnit(u: Unit): Unit {
  return {
    ...u,
    telegraph: u.telegraph ? { ...u.telegraph } : null,
  };
}

export function cloneGrid(grid: TileKind[][]): TileKind[][] {
  return grid.map((row) => [...row]);
}

export function createSnapshot(state: TacticsState): TacticsSnapshot {
  return {
    wave: state.wave,
    wavesCleared: state.wavesCleared,
    turn: state.turn,
    coreHp: state.coreHp,
    grid: cloneGrid(state.grid),
    units: state.units.map(cloneUnit),
    nextEnemySeq: state.nextEnemySeq,
  };
}

export function cloneState(state: TacticsState): TacticsState {
  return {
    ...state,
    grid: cloneGrid(state.grid),
    units: state.units.map(cloneUnit),
    turnStartSnapshot: state.turnStartSnapshot
      ? {
          ...state.turnStartSnapshot,
          grid: cloneGrid(state.turnStartSnapshot.grid),
          units: state.turnStartSnapshot.units.map(cloneUnit),
        }
      : null,
  };
}

export function getUnitAt(state: TacticsState, x: number, y: number): Unit | undefined {
  return state.units.find((u) => u.hp > 0 && u.x === x && u.y === y);
}

export function getUnitById(state: TacticsState, id: string): Unit | undefined {
  return state.units.find((u) => u.hp > 0 && u.id === id);
}

export function getLivingUnits(state: TacticsState, team?: Team): Unit[] {
  return state.units.filter((u) => u.hp > 0 && (team ? u.team === team : true));
}

function pruneDeadUnits(state: TacticsState): void {
  state.units = state.units.filter((u) => u.hp > 0);
}

// ============================================================================
// Relative Telegraph Computation
// ============================================================================

export function computeTelegraphTiles(state: TacticsState, enemy: Unit): TelegraphResult {
  const tg = enemy.telegraph;
  if (!tg || enemy.hp <= 0) {
    return {
      enemyId: enemy.id,
      origin: { x: enemy.x, y: enemy.y },
      dx: 0,
      dy: 0,
      damage: 0,
      pathTiles: [],
      impactTile: null,
      hitKind: 'none',
      hitUnitId: null,
    };
  }

  const pathTiles: GridPos[] = [];
  let impactTile: GridPos | null = null;
  let hitKind: TelegraphResult['hitKind'] = 'none';
  let hitUnitId: string | null = null;

  for (let step = 1; step <= tg.range; step++) {
    const nx = enemy.x + tg.dx * step;
    const ny = enemy.y + tg.dy * step;
    if (!inBounds(nx, ny)) {
      break;
    }

    const tile = state.grid[ny][nx];
    if (tile === 'wall') {
      hitKind = 'wall';
      impactTile = { x: nx, y: ny };
      break;
    }

    pathTiles.push({ x: nx, y: ny });

    if (tile === 'core') {
      hitKind = 'core';
      impactTile = { x: nx, y: ny };
      break;
    }

    const occupant = getUnitAt(state, nx, ny);
    if (occupant && occupant.id !== enemy.id) {
      hitKind = occupant.team === 'warden' ? 'warden' : 'enemy';
      hitUnitId = occupant.id;
      impactTile = { x: nx, y: ny };
      break;
    }
  }

  return {
    enemyId: enemy.id,
    origin: { x: enemy.x, y: enemy.y },
    dx: tg.dx,
    dy: tg.dy,
    damage: tg.damage,
    pathTiles,
    impactTile,
    hitKind,
    hitUnitId,
  };
}

export function computeAllTelegraphs(state: TacticsState): TelegraphResult[] {
  return getLivingUnits(state, 'enemy')
    .filter((e) => e.telegraph !== null)
    .map((e) => computeTelegraphTiles(state, e));
}

export function countThreatenedCoreHits(state: TacticsState): number {
  return computeAllTelegraphs(state).filter((t) => t.hitKind === 'core').length;
}

// ============================================================================
// Movement & Targeting Queries
// ============================================================================

export function getReachableTiles(state: TacticsState, unitId: string): GridPos[] {
  const unit = getUnitById(state, unitId);
  if (!unit || unit.moved) return [];

  const visited = new Set<string>();
  const queue: { x: number; y: number; dist: number }[] = [{ x: unit.x, y: unit.y, dist: 0 }];
  visited.add(`${unit.x},${unit.y}`);
  const results: GridPos[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.dist > 0) {
      const occ = getUnitAt(state, cur.x, cur.y);
      if (!occ) {
        results.push({ x: cur.x, y: cur.y });
      }
    }
    if (cur.dist >= unit.moveRange) continue;

    for (const dir of ORTHO_DIRS) {
      const nx = cur.x + dir.dx;
      const ny = cur.y + dir.dy;
      if (!inBounds(nx, ny)) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;

      const tile = state.grid[ny][nx];
      if (tile !== 'floor') continue;

      const occ = getUnitAt(state, nx, ny);
      // Units may pass through allies of the same team, but cannot pass through opposing units
      if (occ && occ.team !== unit.team) continue;

      visited.add(key);
      queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
    }
  }

  return results;
}

export function getAbilityTargets(state: TacticsState, wardenId: string): GridPos[] {
  const warden = getUnitById(state, wardenId);
  if (!warden || warden.team !== 'warden' || warden.acted) return [];

  const targets: GridPos[] = [];

  if (warden.role === 'striker' || warden.role === 'aegis') {
    for (const dir of ORTHO_DIRS) {
      const nx = warden.x + dir.dx;
      const ny = warden.y + dir.dy;
      if (!inBounds(nx, ny)) continue;
      const occ = getUnitAt(state, nx, ny);
      if (occ) {
        targets.push({ x: nx, y: ny });
      }
    }
    return targets;
  }

  if (warden.role === 'shifter') {
    // Orthogonal line of sight: first unit in each cardinal direction (walls and cores block LOS; pits do NOT)
    for (const dir of ORTHO_DIRS) {
      for (let step = 1; step < GRID_SIZE; step++) {
        const nx = warden.x + dir.dx * step;
        const ny = warden.y + dir.dy * step;
        if (!inBounds(nx, ny)) break;
        const tile = state.grid[ny][nx];
        if (tile === 'wall' || tile === 'core') break;
        const occ = getUnitAt(state, nx, ny);
        if (occ) {
          targets.push({ x: nx, y: ny });
          break;
        }
      }
    }
  }

  return targets;
}

// ============================================================================
// 1-Tile Non-Recursive Bump Semantics
// ============================================================================

function dealDamageToUnit(unit: Unit, amount: number): { dealt: number; ko: boolean; blocked: boolean } {
  if (amount <= 0) return { dealt: 0, ko: false, blocked: false };
  if (unit.shielded) {
    unit.shielded = false;
    return { dealt: 0, ko: false, blocked: true };
  }
  unit.hp = Math.max(0, unit.hp - amount);
  return { dealt: amount, ko: unit.hp <= 0, blocked: false };
}

/**
 * Pure 1-tile non-recursive push:
 * - Empty floor -> target moves 1 tile
 * - Void Pit -> instant KO (bypasses shield)
 * - Wall / Core / Grid Edge -> +1 crash damage & target stays put
 * - Another Unit -> +1 crash damage to BOTH, neither moves
 */
export function applyPush(
  state: TacticsState,
  targetId: string,
  dx: number,
  dy: number,
): PushResult | null {
  const target = getUnitById(state, targetId);
  if (!target) return null;

  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  if (stepX === 0 && stepY === 0) return null;

  const from: GridPos = { x: target.x, y: target.y };
  const nx = target.x + stepX;
  const ny = target.y + stepY;

  // 1. Grid edge -> wall crash
  if (!inBounds(nx, ny)) {
    const res = dealDamageToUnit(target, 1);
    pruneDeadUnits(state);
    return {
      outcome: 'wall-crash',
      from,
      to: from,
      targetId,
      bumpedUnitId: null,
      targetDamage: res.dealt,
      bumpedDamage: 0,
      targetKo: res.ko,
      bumpedKo: false,
    };
  }

  const destTile = state.grid[ny][nx];

  // 2. Void Pit -> instant KO
  if (destTile === 'pit') {
    target.x = nx;
    target.y = ny;
    target.hp = 0;
    pruneDeadUnits(state);
    return {
      outcome: 'pit-ko',
      from,
      to: { x: nx, y: ny },
      targetId,
      bumpedUnitId: null,
      targetDamage: target.maxHp,
      bumpedDamage: 0,
      targetKo: true,
      bumpedKo: false,
    };
  }

  // 3. Wall or Core -> +1 crash damage & stay put
  if (destTile === 'wall' || destTile === 'core') {
    const res = dealDamageToUnit(target, 1);
    pruneDeadUnits(state);
    return {
      outcome: 'wall-crash',
      from,
      to: from,
      targetId,
      bumpedUnitId: null,
      targetDamage: res.dealt,
      bumpedDamage: 0,
      targetKo: res.ko,
      bumpedKo: false,
    };
  }

  // 4. Another Unit -> +1 crash damage to both, neither moves
  const other = getUnitAt(state, nx, ny);
  if (other && other.id !== target.id) {
    const rTarget = dealDamageToUnit(target, 1);
    const rOther = dealDamageToUnit(other, 1);
    pruneDeadUnits(state);
    return {
      outcome: 'unit-crash',
      from,
      to: from,
      targetId,
      bumpedUnitId: other.id,
      targetDamage: rTarget.dealt,
      bumpedDamage: rOther.dealt,
      targetKo: rTarget.ko,
      bumpedKo: rOther.ko,
    };
  }

  // 5. Empty floor -> move cleanly
  target.x = nx;
  target.y = ny;
  return {
    outcome: 'moved',
    from,
    to: { x: nx, y: ny },
    targetId,
    bumpedUnitId: null,
    targetDamage: 0,
    bumpedDamage: 0,
    targetKo: false,
    bumpedKo: false,
  };
}

// ============================================================================
// Player Actions: Move, Ability, Preview, Undo
// ============================================================================

export function moveWarden(state: TacticsState, wardenId: string, toX: number, toY: number): boolean {
  if (state.phase !== 'player-turn') return false;
  const warden = getUnitById(state, wardenId);
  if (!warden || warden.team !== 'warden' || warden.moved) return false;

  const reachable = getReachableTiles(state, wardenId);
  if (!reachable.some((p) => p.x === toX && p.y === toY)) return false;

  warden.x = toX;
  warden.y = toY;
  warden.moved = true;
  return true;
}

export function executeAbility(
  state: TacticsState,
  wardenId: string,
  targetX: number,
  targetY: number,
): AbilityEvent | null {
  if (state.phase !== 'player-turn') return null;
  const warden = getUnitById(state, wardenId);
  if (!warden || warden.team !== 'warden' || warden.acted) return null;

  const validTargets = getAbilityTargets(state, wardenId);
  if (!validTargets.some((t) => t.x === targetX && t.y === targetY)) return null;

  const target = getUnitAt(state, targetX, targetY);
  if (!target) return null;

  if (warden.role === 'striker') {
    const dx = Math.sign(target.x - warden.x);
    const dy = Math.sign(target.y - warden.y);
    const isEnemy = target.team === 'enemy';
    const pushRes = applyPush(state, target.id, dx, dy);
    let strikeDamage = 0;

    if (isEnemy && pushRes && !pushRes.targetKo) {
      const surviving = getUnitById(state, target.id);
      if (surviving) {
        const hit = dealDamageToUnit(surviving, 1);
        strikeDamage = hit.dealt;
        if (hit.ko) {
          pushRes.targetKo = true;
          pruneDeadUnits(state);
        }
      }
    }

    warden.acted = true;
    checkImmediateWaveClear(state);

    let badge = 'PUSH';
    if (pushRes?.outcome === 'pit-ko') {
      badge = 'PIT KO!';
    } else if (pushRes?.targetKo && pushRes?.bumpedKo) {
      badge = 'DOUBLE KO!';
    } else if (pushRes?.targetKo) {
      badge = pushRes.outcome === 'moved' ? 'HIT -1 KO!' : 'CRASH KO!';
    } else if (pushRes?.bumpedKo) {
      badge = 'BUMP KO!';
    } else if (pushRes?.outcome === 'wall-crash') {
      badge = isEnemy ? 'HIT -1 · CRASH -1' : 'CRASH -1';
    } else if (pushRes?.outcome === 'unit-crash') {
      badge = isEnemy ? 'HIT -2 · BUMP -1' : 'CRASH -1 BOTH';
    } else if (isEnemy) {
      badge = 'PUSH · HIT -1';
    }

    return {
      kind: 'push',
      actorId: warden.id,
      targetId: target.id,
      pushResult: pushRes ?? undefined,
      strikeDamage,
      summaryBadge: badge,
    };
  }

  if (warden.role === 'aegis') {
    if (target.team === 'warden') {
      target.shielded = true;
      warden.acted = true;
      return {
        kind: 'shield',
        actorId: warden.id,
        targetId: target.id,
        shieldedUnitIds: [target.id],
        summaryBadge: 'SHIELD ALLY',
      };
    }

    // Target is enemy: push 1 tile (pure bump semantics) + shield Aegis
    const dx = Math.sign(target.x - warden.x);
    const dy = Math.sign(target.y - warden.y);
    const pushRes = applyPush(state, target.id, dx, dy);
    warden.shielded = true;
    warden.acted = true;
    checkImmediateWaveClear(state);

    let badge = 'SHOVE + SHIELD';
    if (pushRes?.outcome === 'pit-ko') badge = 'PIT KO! + SHIELD';
    else if (pushRes?.outcome === 'wall-crash') badge = pushRes.targetKo ? 'CRASH KO!' : 'CRASH -1 + SHIELD';
    else if (pushRes?.targetKo && pushRes.bumpedKo) badge = 'DOUBLE KO!';
    else if (pushRes?.targetKo) badge = 'CRASH KO!';
    else if (pushRes?.bumpedKo) badge = 'BUMP KO!';
    else if (pushRes?.outcome === 'unit-crash') badge = 'CRASH -1 BOTH';

    return {
      kind: 'push',
      actorId: warden.id,
      targetId: target.id,
      pushResult: pushRes ?? undefined,
      shieldedUnitIds: [warden.id],
      summaryBadge: badge,
    };
  }

  if (warden.role === 'shifter') {
    const from: GridPos = { x: warden.x, y: warden.y };
    const to: GridPos = { x: target.x, y: target.y };
    warden.x = to.x;
    warden.y = to.y;
    target.x = from.x;
    target.y = from.y;
    warden.acted = true;

    return {
      kind: 'swap',
      actorId: warden.id,
      targetId: target.id,
      swapFrom: from,
      swapTo: to,
      summaryBadge: 'SWAP!',
    };
  }

  return null;
}

export function previewAbility(
  state: TacticsState,
  wardenId: string,
  targetX: number,
  targetY: number,
): AbilityPreview | null {
  if (state.phase !== 'player-turn') return null;
  const sim = cloneState(state);
  const coreHitsBefore = countThreatenedCoreHits(state);
  const event = executeAbility(sim, wardenId, targetX, targetY);
  if (!event) return null;
  const coreHitsAfter = countThreatenedCoreHits(sim);

  return {
    valid: true,
    kind: event.kind,
    targetId: event.targetId,
    summaryBadge: event.summaryBadge,
    bumpOutcome: event.pushResult?.outcome,
    pushResult: event.pushResult,
    coreHitsBefore,
    coreHitsAfter,
    resultingState: sim,
  };
}

export function canUndoTurn(state: TacticsState): boolean {
  return (
    state.phase === 'player-turn' &&
    state.undoRemaining > 0 &&
    state.turnStartSnapshot !== null &&
    // Undoing an untouched turn would only waste the undo
    JSON.stringify(createSnapshot(state)) !== JSON.stringify(state.turnStartSnapshot)
  );
}

export function undoTurn(state: TacticsState): boolean {
  if (!canUndoTurn(state) || !state.turnStartSnapshot) return false;
  const snap = state.turnStartSnapshot;
  state.wave = snap.wave;
  state.wavesCleared = snap.wavesCleared;
  state.turn = snap.turn;
  state.coreHp = snap.coreHp;
  state.grid = cloneGrid(snap.grid);
  state.units = snap.units.map(cloneUnit);
  state.nextEnemySeq = snap.nextEnemySeq;
  state.undoRemaining = Math.max(0, state.undoRemaining - 1);
  // Keep a fresh deep clone of the restored state so subsequent mutations never alias the snapshot
  state.turnStartSnapshot = createSnapshot(state);
  return true;
}

// ============================================================================
// Enemy Turn Resolution & AI Telegraphing
// ============================================================================

function checkImmediateWaveClear(state: TacticsState): boolean {
  if (state.phase === 'game-over') return false;
  if (getLivingUnits(state, 'enemy').length === 0) {
    state.wavesCleared += 1;
    state.phase = 'wave-clear';
    return true;
  }
  return false;
}

export function resolveSingleEnemyAttack(
  state: TacticsState,
  enemyId: string,
): EnemyActionEvent | null {
  const enemy = getUnitById(state, enemyId);
  if (!enemy || enemy.team !== 'enemy' || enemy.hp <= 0 || !enemy.telegraph) return null;

  const tg = computeTelegraphTiles(state, enemy);
  enemy.telegraph = null;

  let blockedByShield = false;
  let targetKo = false;
  let damageDealt = 0;

  if (tg.hitKind === 'core') {
    damageDealt = 1;
    state.coreHp = Math.max(0, state.coreHp - 1);
  } else if ((tg.hitKind === 'warden' || tg.hitKind === 'enemy') && tg.hitUnitId) {
    const victim = getUnitById(state, tg.hitUnitId);
    if (victim) {
      const hit = dealDamageToUnit(victim, tg.damage);
      damageDealt = hit.dealt;
      blockedByShield = hit.blocked;
      targetKo = hit.ko;
      pruneDeadUnits(state);
    }
  }

  return {
    enemyId: enemy.id,
    origin: tg.origin,
    pathTiles: tg.pathTiles,
    impactTile: tg.impactTile,
    hitKind: tg.hitKind,
    hitUnitId: tg.hitUnitId,
    damage: damageDealt,
    blockedByShield,
    targetKo,
  };
}

function getCorePositions(state: TacticsState): GridPos[] {
  const cores: GridPos[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (state.grid[y][x] === 'core') cores.push({ x, y });
    }
  }
  return cores;
}

function getEnemySpec(archetype: EnemyArchetype): {
  name: string;
  maxHp: number;
  range: number;
  damage: number;
  moveRange: number;
} {
  switch (archetype) {
    case 'dart':
      return { name: 'Dart', maxHp: 2, range: 1, damage: 1, moveRange: 2 };
    case 'lancer':
      return { name: 'Lancer', maxHp: 2, range: 2, damage: 1, moveRange: 2 };
    case 'sniper':
      return { name: 'Sniper', maxHp: 2, range: 4, damage: 1, moveRange: 1 };
    case 'brute':
      return { name: 'Brute', maxHp: 3, range: 1, damage: 2, moveRange: 1 };
  }
}

export function chooseEnemyTelegraph(state: TacticsState, enemy: Unit): RelativeTelegraph {
  const spec = getEnemySpec(enemy.archetype ?? 'dart');
  let bestDir = ORTHO_DIRS[0];
  let bestScore = -999;

  for (const dir of ORTHO_DIRS) {
    const probe: Unit = {
      ...enemy,
      telegraph: { dx: dir.dx, dy: dir.dy, range: spec.range, damage: spec.damage },
    };
    const res = computeTelegraphTiles(state, probe);
    let score = 0;
    if (res.hitKind === 'core') score = 100;
    else if (res.hitKind === 'warden') score = 70;
    else if (res.hitKind === 'enemy') score = -30;
    else if (res.hitKind === 'wall') score = -20;
    else score = res.pathTiles.length * 2;

    if (score > bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }

  return {
    dx: bestDir.dx,
    dy: bestDir.dy,
    range: spec.range,
    damage: spec.damage,
  };
}

function moveAndTelegraphEnemies(state: TacticsState): void {
  const enemies = getLivingUnits(state, 'enemy');
  const cores = getCorePositions(state);
  const wardens = getLivingUnits(state, 'warden');
  const priorities = [...cores, ...wardens.map((w) => ({ x: w.x, y: w.y }))];

  for (const enemy of enemies) {
    const spec = getEnemySpec(enemy.archetype ?? 'dart');
    // Gather candidate floor tiles within enemy moveRange (including current tile)
    enemy.moved = false;
    const candidates: GridPos[] = [{ x: enemy.x, y: enemy.y }, ...getReachableTiles(state, enemy.id)];

    let bestPos: GridPos = { x: enemy.x, y: enemy.y };
    let bestTg: RelativeTelegraph = chooseEnemyTelegraph(state, enemy);
    let bestScore = -999;

    const savedX = enemy.x;
    const savedY = enemy.y;

    for (const pos of candidates) {
      enemy.x = pos.x;
      enemy.y = pos.y;
      const tg = chooseEnemyTelegraph(state, enemy);
      const res = computeTelegraphTiles(state, { ...enemy, telegraph: tg });

      let score = 0;
      if (res.hitKind === 'core') score += 120;
      else if (res.hitKind === 'warden') score += 80;
      else if (res.hitKind === 'enemy') score -= 40;
      else if (res.hitKind === 'wall') score -= 20;

      // Prefer closing distance to nearest core/warden if no direct shot yet
      if (priorities.length > 0) {
        let minDist = 99;
        for (const p of priorities) {
          const d = manhattan(pos, p);
          if (d < minDist) minDist = d;
        }
        // Snipers prefer staying at range 2-3; melee prefer distance 1
        const idealDist = spec.range >= 3 ? 3 : 1;
        score -= Math.abs(minDist - idealDist) * 6;
      }

      if (score > bestScore) {
        bestScore = score;
        bestPos = pos;
        bestTg = tg;
      }
    }

    enemy.x = bestPos.x;
    enemy.y = bestPos.y;
    enemy.telegraph = bestTg;
    // Restore temporarily if needed? No, bestPos is the final position.
    if (bestPos.x === savedX && bestPos.y === savedY) {
      enemy.moved = false;
    }
  }
}

export function finishEnemyTurn(state: TacticsState): TurnPhase {
  pruneDeadUnits(state);

  if (state.coreHp <= 0 || getLivingUnits(state, 'warden').length === 0) {
    state.phase = 'game-over';
    return state.phase;
  }

  if (getLivingUnits(state, 'enemy').length === 0) {
    state.wavesCleared += 1;
    state.phase = 'wave-clear';
    return state.phase;
  }

  moveAndTelegraphEnemies(state);

  // Reset wardens for next player turn
  for (const w of getLivingUnits(state, 'warden')) {
    w.moved = false;
    w.acted = false;
  }

  state.turn += 1;
  state.phase = 'player-turn';
  state.turnStartSnapshot = createSnapshot(state);
  return state.phase;
}

export function resolveEnemyTurn(state: TacticsState): EnemyActionEvent[] {
  state.phase = 'enemy-turn';
  const order = getLivingUnits(state, 'enemy').map((e) => e.id);
  const events: EnemyActionEvent[] = [];

  for (const id of order) {
    const ev = resolveSingleEnemyAttack(state, id);
    if (ev) events.push(ev);
    if (state.coreHp <= 0) break;
  }

  finishEnemyTurn(state);
  return events;
}

// ============================================================================
// Wave Layouts & Initialization
// ============================================================================

interface WaveTemplate {
  /** 5 strings of 5 chars: '.' floor, '#' wall, 'O' pit, 'C' core */
  map: readonly [string, string, string, string, string];
  wardens: readonly [GridPos, GridPos, GridPos];
  enemies: readonly { archetype: EnemyArchetype; x: number; y: number }[];
}

const WAVE_TEMPLATES: readonly WaveTemplate[] = [
  // Wave 1: Crisp onboarding — 2 Darts, 2 Void Pits right next to action
  {
    map: [
      '..O..',
      '.#...',
      '....O',
      '...#.',
      'C.C.C',
    ],
    wardens: [
      { x: 1, y: 3 },
      { x: 2, y: 3 },
      { x: 4, y: 3 },
    ],
    enemies: [
      { archetype: 'dart', x: 2, y: 1 },
      { archetype: 'dart', x: 3, y: 2 },
    ],
  },
  // Wave 2: Introduces Lancer (2-tile beam) + central Void Pit
  {
    map: [
      '....O',
      '.#..#',
      '..O..',
      '.....',
      'C.C.C',
    ],
    wardens: [
      { x: 0, y: 3 },
      { x: 2, y: 3 },
      { x: 4, y: 3 },
    ],
    enemies: [
      { archetype: 'lancer', x: 2, y: 0 },
      { archetype: 'dart', x: 1, y: 2 },
      { archetype: 'dart', x: 3, y: 2 },
    ],
  },
  // Wave 3: Introduces Sniper (4-tile rail) + twin pits
  {
    map: [
      '.....',
      '.O.#.',
      '...O.',
      '.#...',
      'C.C.C',
    ],
    wardens: [
      { x: 0, y: 3 },
      { x: 2, y: 3 },
      { x: 4, y: 3 },
    ],
    enemies: [
      { archetype: 'sniper', x: 0, y: 0 },
      { archetype: 'lancer', x: 4, y: 1 },
      { archetype: 'dart', x: 2, y: 1 },
    ],
  },
  // Wave 4: Introduces Brute (3 HP, 2 dmg) + flanking pits
  {
    map: [
      'O...O',
      '..#..',
      '.O...',
      '...#.',
      'C.C.C',
    ],
    wardens: [
      { x: 1, y: 3 },
      { x: 2, y: 3 },
      { x: 4, y: 3 },
    ],
    enemies: [
      { archetype: 'brute', x: 2, y: 2 },
      { archetype: 'lancer', x: 1, y: 0 },
      { archetype: 'sniper', x: 3, y: 0 },
    ],
  },
  // Wave 5: Crossfire corridor — 4 enemies (the open top row links both side pockets)
  {
    map: [
      '.....',
      '.#.#.',
      'O...O',
      '.....',
      'C.C.C',
    ],
    wardens: [
      { x: 1, y: 3 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ],
    enemies: [
      { archetype: 'brute', x: 2, y: 1 },
      { archetype: 'lancer', x: 0, y: 1 },
      { archetype: 'lancer', x: 4, y: 1 },
      { archetype: 'sniper', x: 4, y: 0 },
    ],
  },
  // Wave 6: Gauntlet — 4 heavy foes
  {
    map: [
      '.O.O.',
      '#....',
      '..O.#',
      '.....',
      'C.C.C',
    ],
    wardens: [
      { x: 0, y: 3 },
      { x: 2, y: 3 },
      { x: 4, y: 3 },
    ],
    enemies: [
      { archetype: 'brute', x: 1, y: 1 },
      { archetype: 'brute', x: 3, y: 2 },
      { archetype: 'sniper', x: 2, y: 0 },
      { archetype: 'lancer', x: 4, y: 1 },
    ],
  },
];

function parseGrid(map: readonly [string, string, string, string, string]): TileKind[][] {
  return map.map((row) =>
    row.split('').map((ch): TileKind => {
      if (ch === '#') return 'wall';
      if (ch === 'O') return 'pit';
      if (ch === 'C') return 'core';
      return 'floor';
    }),
  );
}

function createWarden(role: WardenRole, pos: GridPos): Unit {
  const names: Record<WardenRole, string> = {
    striker: 'Striker',
    aegis: 'Aegis',
    shifter: 'Shifter',
  };
  return {
    id: `warden-${role}`,
    team: 'warden',
    name: names[role],
    role,
    x: pos.x,
    y: pos.y,
    hp: 3,
    maxHp: 3,
    moveRange: 2,
    shielded: false,
    moved: false,
    acted: false,
    telegraph: null,
  };
}

function createEnemy(archetype: EnemyArchetype, seq: number, x: number, y: number): Unit {
  const spec = getEnemySpec(archetype);
  return {
    id: `enemy-${seq}`,
    team: 'enemy',
    name: spec.name,
    archetype,
    x,
    y,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    moveRange: spec.moveRange,
    shielded: false,
    moved: false,
    acted: false,
    telegraph: null,
  };
}

/** Floor connected to the wardens. Anything outside can neither be reached nor walk out. */
export function getConnectedFloor(state: Pick<TacticsState, 'grid' | 'units'>): Set<string> {
  const queue: GridPos[] = state.units
    .filter((u) => u.team === 'warden')
    .map((u) => ({ x: u.x, y: u.y }));
  const seen = new Set(queue.map((p) => `${p.x},${p.y}`));
  for (let i = 0; i < queue.length; i++) {
    for (const dir of ORTHO_DIRS) {
      const x = queue[i].x + dir.dx;
      const y = queue[i].y + dir.dy;
      const key = `${x},${y}`;
      if (!inBounds(x, y) || state.grid[y][x] !== 'floor' || seen.has(key)) continue;
      seen.add(key);
      queue.push({ x, y });
    }
  }
  return seen;
}

export function createWaveState(
  wave: number,
  coreHp = MAX_CORE_HP,
  wavesCleared = 0,
): TacticsState {
  const idx = (wave - 1) % WAVE_TEMPLATES.length;
  const tpl = WAVE_TEMPLATES[idx];
  const grid = parseGrid(tpl.map);

  const units: Unit[] = [
    createWarden('striker', tpl.wardens[0]),
    createWarden('aegis', tpl.wardens[1]),
    createWarden('shifter', tpl.wardens[2]),
  ];

  let nextEnemySeq = 1;
  const escalation = Math.floor((wave - 1) / WAVE_TEMPLATES.length);

  for (const e of tpl.enemies) {
    // Escalate enemy types in Endless loops (Wave 7+)
    let arch = e.archetype;
    if (escalation >= 1 && arch === 'dart') arch = 'lancer';
    if (escalation >= 2 && arch === 'lancer') arch = 'brute';
    units.push(createEnemy(arch, nextEnemySeq++, e.x, e.y));
  }

  // On Endless Wave 7+, add an extra enemy on the first free, connected top-row tile
  if (escalation >= 1) {
    const connected = getConnectedFloor({ grid, units });
    for (let x = 0; x < GRID_SIZE; x++) {
      if (connected.has(`${x},0`) && !units.some((u) => u.x === x && u.y === 0)) {
        units.push(createEnemy(escalation >= 2 ? 'brute' : 'sniper', nextEnemySeq++, x, 0));
        break;
      }
    }
  }

  const state: TacticsState = {
    wave,
    wavesCleared,
    turn: 1,
    phase: 'player-turn',
    coreHp: Math.max(1, Math.min(MAX_CORE_HP, coreHp)),
    maxCoreHp: MAX_CORE_HP,
    grid,
    units,
    undoRemaining: 1,
    turnStartSnapshot: null,
    nextEnemySeq,
  };

  // Assign initial relative telegraphs to all enemies so Turn 1 starts live with readable threats
  for (const enemy of getLivingUnits(state, 'enemy')) {
    enemy.telegraph = chooseEnemyTelegraph(state, enemy);
  }

  state.turnStartSnapshot = createSnapshot(state);
  return state;
}

export function createInitialGame(): TacticsState {
  return createWaveState(1, MAX_CORE_HP, 0);
}

export function advanceToNextWave(state: TacticsState): TacticsState {
  return createWaveState(state.wave + 1, state.coreHp, state.wavesCleared);
}
