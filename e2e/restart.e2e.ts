import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock } from './helpers';

/** Proves the game itself is accepting input or simulating, not just that the overlay closed. */
type Probe = (page: Page) => Promise<void>;

/** For games that stop their loop on pause: only a resumed loop requests frames. */
const framesAdvance: Probe = async (page) => {
  const frames = () => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
  const before = await frames();
  await expect.poll(frames).toBeGreaterThan(before + 5);
};

const changes =
  (selector: string, act: (page: Page) => Promise<void> = async () => {}): Probe =>
  async (page) => {
    const el = page.locator(selector).first();
    const before = await el.textContent();
    await act(page);
    await expect.poll(() => el.textContent()).not.toBe(before);
  };

/** Idle games ask before wiping a run; dismissing the prompt must leave them running. */
const dismissModal = async (page: Page): Promise<void> => {
  await page.locator('.stage-container').getByRole('button', { name: /cancel|keep/i }).click();
};

const PROBES: Record<string, Probe> = {
  'Orbit Swarm': framesAdvance,
  'Ricochet Dash': framesAdvance,
  'Prism Breaker': framesAdvance,
  'Car Park': framesAdvance,
  'Vector Putt': framesAdvance,
  'Geo Merge': framesAdvance,
  'Gravity Flip': framesAdvance,
  'Circuit Pulse': framesAdvance,
  'Hex Shift': changes('.stage-container', async (page) => {
    for (const key of 'qweasd') {
      await page.keyboard.press(key);
      await page.waitForTimeout(250);
    }
  }),
  'Tile Tactics': changes('.stage-container', (page) => page.keyboard.press('Space')),
  PolyHand: changes('.ph-toolbar', (page) => page.locator('.ph-hand .ph-card').first().click()),
  'Grid Duel': async (page) => {
    const second = page.locator('.gd-hand-player .gd-card-btn').nth(1);
    await second.click();
    await expect(second).toHaveAttribute('aria-pressed', 'true');
  },
  'Pyramid Pulse': changes('[data-el="stock-count"]', (page) =>
    page.locator('[data-el="stock"]').click()
  ),
  Chess: async (page) => {
    await page.getByRole('button', { name: 'Start Game', exact: true }).click();
    await changes('.bd-moves', async (p) => {
      await p.locator('[data-sq="e2"]').click();
      await p.locator('[data-sq="e4"]').click();
    })(page);
  },
  Reversi: async (page) => {
    await page.getByRole('button', { name: 'White', exact: true }).click(); // the computer opens
    await changes('.bd-moves', (p) =>
      p.getByRole('button', { name: 'Start Game', exact: true }).click()
    )(page);
  },
  'Four Drop': async (page) => {
    await page.getByRole('button', { name: 'Start Game', exact: true }).click();
    await changes('.bd-moves', (p) => p.locator('[data-col="3"]').first().click())(page);
  },
  'Flag Guess': async (page) => {
    await page.getByRole('button', { name: /Classic/ }).click();
    await changes('.fg-status', (p) => p.locator('.fg-choice').first().click())(page);
  },
  'Node Flow': async (page) => {
    await dismissModal(page);
    await framesAdvance(page);
  },
  'Micro Ledger': async (page) => {
    await dismissModal(page);
    await changes('.ml-energy-val', (p) => p.locator('.ml-core-btn').click())(page);
  },
  'Orbit Miner': async (page) => {
    await dismissModal(page);
    await changes('.om-stat-val')(page);
  },
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: number };
    w.__frames = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf((t) => {
        w.__frames++;
        cb(t);
      });
  });
});

test('every game in the catalogue has a probe', async ({ page }) => {
  await page.goto('/');
  await unlock(page);
  const titles = await page.locator('.game-card-title').allTextContents();
  expect(titles.sort()).toEqual(Object.keys(PROBES).sort());
});

for (const [title, probe] of Object.entries(PROBES)) {
  test(`${title}: lock, unlock, then Restart leaves it playable`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openGame(page, title);
    await page.keyboard.press('Alt+c');
    await expect(page.locator('#calc-layer')).toBeVisible();
    await unlock(page);
    await expect(pauseOverlay(page)).toBeVisible();
    await pauseOverlay(page).getByRole('button', { name: 'Restart' }).click();
    await expect(pauseOverlay(page)).toBeHidden();
    await probe(page);
    expect(errors).toEqual([]);
  });

  test(`${title}: header Restart with the controls card open leaves it playable`, async ({
    page,
  }) => {
    await openGame(page, title);
    await page.getByRole('button', { name: 'Show controls' }).click();
    await page.getByRole('button', { name: 'Restart game' }).click();
    await probe(page);
  });
}
