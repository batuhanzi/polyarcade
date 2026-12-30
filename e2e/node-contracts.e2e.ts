import { expect, test, type Page } from '@playwright/test';
import { openGame, unlock } from './helpers';

const node = (id: string, type: string, gx: number, gy: number) => ({ id, type, gx, gy });
const wire = (id: string, from: string, to: string) => ({ id, from, to });

/** Phones without Inter fall back to a wider font */
const widenText = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        '.stage-shell, .stage-shell * { font-family: "DejaVu Sans", Verdana, sans-serif !important; }';
      document.head.append(style);
    });
  });

/** Two generators, two amplifiers, one sink: 8 pulses per second */
const SAVE = {
  version: 2,
  graph: {
    nodes: [
      node('n_1', 'generator', 0, 2),
      node('n_2', 'generator', 0, 5),
      node('n_3', 'amplifier', 4, 3),
      node('n_4', 'amplifier', 8, 3),
      node('n_5', 'sink', 12, 3),
    ],
    edges: [wire('e_6', 'n_1', 'n_3'), wire('e_7', 'n_2', 'n_3'), wire('e_8', 'n_3', 'n_4'), wire('e_9', 'n_4', 'n_5')],
  },
  currency: 5000,
  runEarned: 9000,
  peakFlow: 8,
  upgrades: { pulseSpeed: 0, ampBoost: 0, genOverclock: 0 },
  prestigeCount: 0,
  prestigeMult: 1,
  hintDismissed: true,
};
const NEARLY_DONE = { kind: 'few-nodes', target: 1, limit: 3, reward: 700, done: false };

async function openWith(page: Page, contracts?: object): Promise<void> {
  await openGame(page, 'Node Flow'); // the first unlock clears saves from before the rebalance
  await page.goto('about:blank');
  await page.goto('/');
  await page.evaluate((data) => {
    localStorage.setItem('polyarcade:v1:state:node-flow', JSON.stringify({ v: 1, data: { ...data, savedAtMs: Date.now() } }));
  }, { ...SAVE, ...(contracts ? { contracts } : {}) });
  await reopen(page);
}

async function reopen(page: Page): Promise<void> {
  await unlock(page);
  await page.getByRole('button', { name: 'Play Node Flow', exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
}

const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('polyarcade:v1:state:node-flow')!).data);
const goal = (page: Page) => page.locator('.nf-contract-goal');

test('an older save gets a contract after a wait, a reload keeps it and Skip starts a new wait', async ({ page }) => {
  await openWith(page);
  await expect(goal(page)).toHaveText(/^Next contract in (1:00|0:5\d)$/);

  await openWith(page, { active: null, wait: 0.3, turn: 0 });
  await expect(goal(page)).toHaveText(/^Reach .* with at most 1 Amplifier$/);
  const text = await goal(page).textContent();
  await page.reload();
  await reopen(page);
  await expect(goal(page)).toHaveText(text!);

  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(goal(page)).toHaveText(/^Next contract in/);
  expect((await saved(page)).contracts).toMatchObject({ active: null, turn: 1 });
});

test('a finished contract pays once and does not count towards Prestige', async ({ page }) => {
  await openWith(page, { active: NEARLY_DONE, wait: 0, turn: 2 });
  await expect(page.locator('.nf-contract')).toContainText('Nodes 5/3');
  const claim = page.getByRole('button', { name: /^Claim/ });
  await expect(claim).toHaveCount(0);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'Clear Board & Refund Nodes' }).click();
  await expect(claim).toBeVisible();
  const before = await saved(page);
  await claim.click();
  await expect(claim).toHaveCount(0);
  const after = await saved(page);
  expect(after.currency - before.currency).toBeGreaterThanOrEqual(700);
  expect(after.currency - before.currency).toBeLessThan(730);
  expect(after.runEarned - before.runEarned).toBeLessThan(30);
  expect(after.contracts.active).toBeNull();
  await expect(goal(page)).toHaveText('Contracts start at 4 nodes');
});

for (const [name, width, height] of [
  ['upright', 360, 640],
  ['sideways', 740, 360],
] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('the card stays clear of the grid and folds away', async ({ page }) => {
      await widenText(page);
      // The longest texts it can hold
      const active = { kind: 'equal-sinks', target: 123_450_000, limit: 2, reward: 123_450_000, done: false };
      await openWith(page, { active, wait: 0, turn: 2, open: true });
      const body = page.locator('.nf-contract-body');
      const box = (await body.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      const skip = (await page.getByRole('button', { name: 'Skip', exact: true }).boundingBox())!;
      expect(skip.y + skip.height).toBeLessThanOrEqual(box.y + box.height);
      const top = (await goal(page).boundingBox())!;
      expect(top.y).toBeGreaterThanOrEqual(box.y);
      if (name === 'upright') {
        // Progress, reward and Skip share one row
        const reward = (await page.locator('.nf-contract-reward').boundingBox())!;
        expect(Math.abs(reward.y + reward.height / 2 - (skip.y + skip.height / 2))).toBeLessThan(4);
        const upgrades = (await page.locator('.nf-island-upgrades').boundingBox())!;
        // Eight rows of 22px
        expect(upgrades.y - (box.y + box.height)).toBeGreaterThan(7 * 22 + 30);
      } else {
        expect(box.x).toBeGreaterThanOrEqual(width - 190);
      }

      await page.getByRole('button', { name: 'Hide contract' }).tap();
      await expect(body).toBeHidden();
      await page.locator('.nf-upgrade-btn').first().tap();
      await expect(page.locator('.nf-upgrade-lv').first()).toHaveText('Lv.1');
      await page.getByRole('button', { name: 'Show contract' }).tap();
      await expect(body).toBeVisible();
    });

    test('a folded finished contract is claimed with one tap', async ({ page }) => {
      await widenText(page);
      await openWith(page, { active: { ...NEARLY_DONE, done: true }, wait: 0, turn: 2, open: false });
      await page.getByRole('button', { name: 'Claim +700 pulses' }).tap();
      await expect(page.locator('.nf-toast')).toHaveText('Contract paid 700 pulses');
    });
  });
}
