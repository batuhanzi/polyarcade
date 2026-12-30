import {
  GENERATORS,
  TECH_NODES,
  autoBuy,
  buyShop,
  computeClickPower,
  computeTotalRate,
  createInitialState,
  getArtifactGoal,
  getNextGeneratorCost,
  getPrestigePreview,
  getTechCost,
  hasTech,
  isTechUnlocked,
  performPrestige,
  quoteGeneratorBuy,
  type LedgerState,
} from '../ledger-engine';
import { getAutoPulses, type ShopId, type ShopLevels } from '../ledger-shop';

/**
 * Plays one run up to the next artifact, as a player who always buys the best value next, one
 * purchase every two seconds at most, and clicks at the given speed. Returns the seconds it took.
 */
function playRunBuying(state: LedgerState, clicksPerSec: number, tens: boolean): number {
  let time = 0;
  const income = (): number =>
    computeTotalRate(state) +
    (clicksPerSec + getAutoPulses(state.shop)) * computeClickPower(state);
  const wait = (sec: number): void => {
    const gained = income() * sec;
    time += sec;
    state.energy += gained;
    state.runEnergyEarned += gained;
  };
  for (;;) {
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
      if (tens) {
        consider(
          quoteGeneratorBuy(state, def.id, '10').cost,
          () => (state.owned[def.id] += 10),
          () => (state.owned[def.id] -= 10)
        );
      }
    }
    for (const tech of TECH_NODES) {
      if (hasTech(state, tech.id) || !isTechUnlocked(state, tech.id)) continue;
      consider(
        getTechCost(state, tech.id),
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
      return time;
    }
    wait(toBuy);
    state.energy -= pick!.cost;
    pick!.buy();
    autoBuy(state);
  }
}

/** The same, with the bulk discount used for whole runs or not at all, whichever is faster */
function playRun(state: LedgerState, clicksPerSec: number): number {
  const single = playRunBuying(structuredClone(state), clicksPerSec, false);
  if (state.shop.bulk === 0) return single;
  return Math.min(single, playRunBuying(structuredClone(state), clicksPerSec, true));
}

/**
 * Seconds each run takes with a reset for every artifact. After a reset the next upgrades of `plan`
 * are bought in order, as soon as the Seals are there.
 */
export function simulateRuns(
  runs: number,
  clicksPerSec: number,
  plan: readonly ShopId[] = []
): number[] {
  const state = createInitialState(1);
  const wanted = [...plan];
  const took: number[] = [];
  while (took.length < runs) {
    took.push(playRun(state, clicksPerSec));
    state.runEnergyEarned = getArtifactGoal(state.artifacts);
    if (performPrestige(state, 1) <= 0) throw new Error('prestige refused');
    while (wanted.length > 0 && buyShop(state, wanted[0])) wanted.shift();
  }
  return took;
}

/** Seconds the run after `artifacts` artifacts takes with these shop levels */
export function simulateRunWith(artifacts: number, shop: ShopLevels, clicksPerSec: number): number {
  const state = createInitialState(1);
  state.artifacts = artifacts - 1;
  state.shop = shop;
  state.runEnergyEarned = getArtifactGoal(artifacts - 1);
  performPrestige(state, 1);
  return playRun(state, clicksPerSec);
}
