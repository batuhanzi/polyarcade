import {
  advanceToNextWave,
  cloneState,
  createInitialGame,
  executeAbility,
  getAbilityTargets,
  getLivingUnits,
  getReachableTiles,
  moveWarden,
  offerPerks,
  resolveSingleEnemyAttack,
  resolveEnemyTurn,
  type TacticsState,
} from '../tactics';

/** How good the position is once the enemies have made the attacks they are showing */
function judge(state: TacticsState): number {
  const after = cloneState(state);
  for (const enemy of getLivingUnits(after, 'enemy')) resolveSingleEnemyAttack(after, enemy.id);
  const wardens = getLivingUnits(after, 'warden');
  return (
    after.coreHp * 60 +
    wardens.length * 40 +
    wardens.reduce((sum, w) => sum + w.hp * 8 + (w.shielded ? 3 : 0), 0) -
    getLivingUnits(after, 'enemy').reduce((sum, e) => sum + 25 + e.hp * 10, 0)
  );
}

/** Best single Warden action (move, ability, or both in either order) from here, if any helps */
function bestAction(state: TacticsState): TacticsState | null {
  let best: TacticsState | null = null;
  let bestScore = judge(state) + 0.5;
  const consider = (next: TacticsState): void => {
    const score = judge(next);
    if (score > bestScore) {
      bestScore = score;
      best = next;
    }
  };
  for (const { id, x, y } of getLivingUnits(state, 'warden')) {
    for (const to of [{ x, y }, ...getReachableTiles(state, id)]) {
      const moved = cloneState(state);
      if ((to.x !== x || to.y !== y) && !moveWarden(moved, id, to.x, to.y)) continue;
      consider(moved);
      for (const target of getAbilityTargets(moved, id)) {
        const acted = cloneState(moved);
        if (executeAbility(acted, id, target.x, target.y)) consider(acted);
      }
    }
  }
  return best;
}

/** Plays a whole run sensibly but without planning ahead. Returns the waves cleared. */
export function playRun(rng: () => number, takesPerks = true, maxWaves = 60): number {
  let state = createInitialGame(rng);
  while (state.phase !== 'game-over' && state.wavesCleared < maxWaves) {
    if (state.phase === 'wave-clear') {
      offerPerks(state, rng);
      state = advanceToNextWave(state, takesPerks ? (state.offers[0] ?? null) : null, rng);
      continue;
    }
    for (let next = bestAction(state); next; next = bestAction(state)) {
      state = next;
      if (state.phase !== 'player-turn') break;
    }
    if (state.phase === 'player-turn') {
      if (state.turn > 60) break;
      resolveEnemyTurn(state);
    }
  }
  return state.wavesCleared;
}
