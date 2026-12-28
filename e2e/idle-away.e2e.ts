import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock } from './helpers';

const HOUR = 3_600_000;
const skipTime = (page: Page, ms: number) =>
  page.evaluate((d) => {
    (window as unknown as { __skew: number }).__skew += d;
  }, ms);
const resume = (page: Page) => pauseOverlay(page).getByRole('button', { name: 'Resume' }).click();

interface IdleGame {
  title: string;
  id: string;
  field: string;
  /** Income per second at the start of a fresh run after `setup` */
  minRate: number;
  setup?: (page: Page) => Promise<void>;
}

const GAMES: IdleGame[] = [
  { title: 'Node Flow', id: 'node-flow', field: 'currency', minRate: 1 },
  { title: 'Orbit Miner', id: 'orbit-miner', field: 'crystals', minRate: 1 },
  {
    title: 'Micro Ledger',
    id: 'micro-ledger',
    field: 'energy',
    minRate: 0.05,
    setup: async (page) => {
      for (let i = 0; i < 16; i++) await page.locator('.ml-core-btn').click();
      await page.locator('.ml-buy-btn').first().click();
    },
  },
];

const saved = (page: Page, g: IdleGame): Promise<number> =>
  page.evaluate(
    ([id, field]) =>
      JSON.parse(localStorage.getItem(`polyarcade:v1:state:${id}`) ?? '{}').data[field],
    [g.id, g.field]
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __skew: number };
    w.__skew = 0;
    const now = Date.now.bind(Date);
    Date.now = () => now() + w.__skew;
  });
});

for (const g of GAMES) {
  test(`${g.title}: time locked is credited once, a manual pause is not`, async ({ page }) => {
    await openGame(page, g.title);
    await g.setup?.(page);

    // Manual pause: nothing earned
    await page.keyboard.press('p');
    await skipTime(page, HOUR);
    await resume(page);
    await page.keyboard.press('Alt+c');
    const before = await saved(page, g);
    expect(before).toBeLessThan(100);

    // Locked for an hour
    await skipTime(page, HOUR);
    await unlock(page);
    await resume(page);
    await expect(page.locator('.stage-container')).toContainText(/while away/);
    await page.keyboard.press('p');
    await page.keyboard.press('Alt+c');
    const after = await saved(page, g);
    expect(after - before).toBeGreaterThanOrEqual(3600 * g.minRate);

    // Already paused by hand when locked: earns nothing more
    await skipTime(page, HOUR);
    await unlock(page);
    await resume(page);
    await page.keyboard.press('p');
    await page.keyboard.press('Alt+c');
    expect((await saved(page, g)) - after).toBeLessThan((after - before) / 10);
  });

  test(`${g.title}: locked time is capped at 8 hours`, async ({ page }) => {
    await openGame(page, g.title);
    await g.setup?.(page);
    const gainAfter = async (ms: number): Promise<number> => {
      await page.keyboard.press('Alt+c');
      const start = await saved(page, g);
      await skipTime(page, ms);
      await unlock(page);
      await resume(page);
      await page.keyboard.press('p');
      const gain = (await saved(page, g)) - start;
      await resume(page);
      return gain;
    };
    const eight = await gainAfter(8 * HOUR);
    const twenty = await gainAfter(20 * HOUR);
    expect(eight).toBeGreaterThan(0);
    expect(Math.abs(twenty / eight - 1)).toBeLessThan(0.02);
  });
}
