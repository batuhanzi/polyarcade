import { CONTRACT_REWARD_SECONDS, CONTRACT_WAIT_AFTER_CLAIM, CONTRACT_WAIT_AFTER_SKIP } from '../contracts';
import {
  MAX_HOP_DEPTH,
  MAX_UPGRADE_LEVEL,
  STARTING_CURRENCY,
  createEmptyUpgrades,
  getAmplifierMultiplier,
  getGeneratorBaseOutput,
  getNodeCost,
  getPrestigePreview,
  getPrestigeThreshold,
  getPulseSpeedMultiplier,
  getUpgradeCost,
  type UpgradeKey,
} from '../graph';

/** Splitters copy their input. Feeding each into the next two in line grows the flow by this much. */
const SPLITTER_GAIN = 1.618;

/**
 * A player with a perfect layout who always buys the best value next, one purchase every three
 * seconds at most. They prestige at `ahead` squared times the goal, which gives `ahead` times the
 * gain. With `buildSeconds` they also finish every contract that long after it is offered, without
 * losing any flow to the rebuilding. Returns the seconds each run took.
 */
export function simulateRuns(runs: number, ahead = 1, buildSeconds = Infinity): number[] {
  const took: number[] = [];
  let mult = 1;
  for (let count = 0; count < runs; count++) {
    const nodes = { generator: 1, amplifier: 0, splitter: 0 };
    const upgrades = createEmptyUpgrades();
    let currency = STARTING_CURRENCY;
    let earned = 0;
    let time = 0;
    let offerAt = CONTRACT_WAIT_AFTER_SKIP;
    let reward: number | null = null;
    const rate = (): number =>
      nodes.generator *
      getGeneratorBaseOutput(upgrades) *
      getPulseSpeedMultiplier(upgrades) *
      mult *
      getAmplifierMultiplier(upgrades) ** nodes.amplifier *
      SPLITTER_GAIN ** nodes.splitter;
    const goal = getPrestigeThreshold(mult) * ahead * ahead;
    for (;;) {
      const now = rate();
      let best: { cost: number; score: number; buy: () => void } | null = null;
      const consider = (cost: number, buy: () => void, undo: () => void): void => {
        buy();
        const more = rate() - now;
        undo();
        const score = Math.max(0, cost - currency) / now + cost / more;
        if (!best || score < best.score) best = { cost, score, buy };
      };
      for (const type of ['generator', 'amplifier', 'splitter'] as const) {
        if (type !== 'generator' && nodes.amplifier + nodes.splitter >= MAX_HOP_DEPTH - 1) continue;
        consider(getNodeCost(type, nodes[type]), () => nodes[type]++, () => nodes[type]--);
      }
      for (const key of Object.keys(upgrades) as UpgradeKey[]) {
        if (upgrades[key] >= MAX_UPGRADE_LEVEL) continue;
        consider(getUpgradeCost(key, upgrades[key]), () => upgrades[key]++, () => upgrades[key]--);
      }
      const pick = best! as { cost: number; score: number; buy: () => void };
      const toGoal = (goal - earned) / now;
      const toBuy = Math.max(3, (pick.cost - currency) / now);
      const contractAt = buildSeconds === Infinity ? Infinity : reward === null ? offerAt : offerAt + buildSeconds;
      const toContract = Math.max(0, contractAt - time);
      const wait = Math.min(toGoal, toBuy, toContract);
      time += wait;
      earned += now * wait;
      currency += now * wait;
      if (toGoal <= Math.min(toBuy, toContract)) break;
      if (toContract < toBuy) {
        if (reward === null) {
          reward = now * CONTRACT_REWARD_SECONDS;
        } else {
          // Contract pulses do not count towards the prestige goal
          currency += reward;
          reward = null;
          offerAt = time + CONTRACT_WAIT_AFTER_CLAIM;
        }
        continue;
      }
      currency -= pick.cost;
      pick.buy();
    }
    mult = getPrestigePreview(goal * 1.000001, mult).nextMult;
    took.push(time);
  }
  return took;
}
