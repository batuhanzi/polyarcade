import {
  GENERATORS,
  TECH_NODES,
  computeClickPower,
  computeTotalRate,
  createInitialState,
  getNextGeneratorCost,
  getPrestigePreview,
  hasTech,
  isTechUnlocked,
  performPrestige,
} from '../ledger-engine';

/**
 * A player who always buys the best value next, one purchase every two seconds at most, clicks at
 * the given speed and prestiges for every artifact. Returns the seconds of play each run took.
 */
export function simulateRuns(runs: number, clicksPerSec: number): number[] {
  const state = createInitialState(1);
  const took: number[] = [];
  let time = 0;
  let start = 0;
  const income = (): number => computeTotalRate(state) + clicksPerSec * computeClickPower(state);
  const wait = (sec: number): void => {
    const gained = income() * sec;
    time += sec;
    state.energy += gained;
    state.runEnergyEarned += gained;
  };
  while (took.length < runs) {
    const now = income();
    let best: { cost: number; score: number; buy: () => void } | null = null;
    const consider = (cost: number, buy: () => void, undo: () => void): void => {
      buy();
      const gain = income() - now;
      undo();
      if (gain <= 0) return;
      const score = Math.max(0, cost - state.energy) / now + cost / gain;
      if (!best || score < best.score) best = { cost, score, buy };
    };
    for (const def of GENERATORS) {
      consider(
        getNextGeneratorCost(def, state.owned[def.id]),
        () => state.owned[def.id]++,
        () => state.owned[def.id]--
      );
    }
    for (const tech of TECH_NODES) {
      if (hasTech(state, tech.id) || !isTechUnlocked(state, tech.id)) continue;
      consider(
        tech.cost,
        () => state.researched.push(tech.id),
        () => state.researched.pop()
      );
    }
    const pick = best as { cost: number; score: number; buy: () => void } | null;
    const target = getPrestigePreview(state).nextArtifactAt;
    const toPrestige = (target - state.runEnergyEarned) / now;
    const toBuy = pick ? Math.max(2, (pick.cost - state.energy) / now) : Infinity;
    if (toPrestige <= toBuy) {
      wait(Math.max(0, toPrestige) * (1 + 1e-9) + 1e-6);
      if (performPrestige(state, 1) <= 0) throw new Error('prestige refused');
      took.push(time - start);
      start = time;
      continue;
    }
    wait(toBuy);
    state.energy -= pick!.cost;
    pick!.buy();
  }
  return took;
}
