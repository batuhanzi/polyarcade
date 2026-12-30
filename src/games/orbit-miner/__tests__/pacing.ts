import {
  computeCometReward,
  computeSteadyStateRate,
  createInitialSaveState,
  executeSectorJump,
  getCometSpawnInterval,
  getSectorJumpThreshold,
  getUpgradeCost,
  type UpgradeKey,
} from '../miner-engine';

const KEYS: readonly UpgradeKey[] = ['drones', 'beamPower', 'thrusterSpeed', 'cargoBay', 'cometScanner'];

/**
 * A player who always buys the best value next, one purchase every two seconds at most, and
 * jumps as soon as possible. Returns the seconds of play each sector took.
 */
export function simulateSectors(sectors: number, catchesComets: boolean): number[] {
  const state = createInitialSaveState(1);
  const took: number[] = [];
  let time = 0;
  let start = 0;
  const income = (): number =>
    computeSteadyStateRate(state) +
    (catchesComets
      ? computeCometReward(state) / getCometSpawnInterval(state.upgrades.cometScanner, state.sector)
      : 0);
  const wait = (sec: number): void => {
    time += sec;
    state.crystals += income() * sec;
    state.sectorCrystalsEarned += income() * sec;
  };
  while (took.length < sectors) {
    const now = income();
    let best: { key: UpgradeKey; cost: number; score: number } | null = null;
    for (const key of KEYS) {
      const cost = getUpgradeCost(key, state.upgrades[key], state.sector);
      state.upgrades[key]++;
      const gain = income() - now;
      state.upgrades[key]--;
      if (gain <= 0) continue;
      const score = Math.max(0, cost - state.crystals) / now + cost / gain;
      if (!best || score < best.score) best = { key, cost, score };
    }
    const toJump = (getSectorJumpThreshold(state.sector) - state.sectorCrystalsEarned) / now;
    const toBuy = Math.max(2, (best!.cost - state.crystals) / now);
    if (toJump <= toBuy) {
      wait(Math.max(0, toJump) + 1e-6);
      if (!executeSectorJump(state, 1)) throw new Error('jump refused');
      took.push(time - start);
      start = time;
      continue;
    }
    wait(toBuy);
    state.crystals -= best!.cost;
    state.upgrades[best!.key]++;
  }
  return took;
}
