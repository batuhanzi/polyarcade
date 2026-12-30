import { expect, test, type Page } from '@playwright/test';
import { pauseOverlay, unlock, widenText } from './helpers';

const STATE_KEY = 'polyarcade:v1:state:gravity-flip';
const BEST_KEY = 'polyarcade:v1:best:gravity-flip';

/** Puts the exit of the first `count` chambers on their spawn point: any move clears them */
async function openGravityFlip(page: Page, count: number, state?: object): Promise<void> {
  let seen = 0;
  await page.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /(spawn:\{x:([^,]+),y:([^,]+),gDir:[^}]+\},exit:)\{x:[^,]+,y:[^,]+,/g,
      (whole, head: string, x: string, y: string) =>
        seen++ < count ? `${head}{x:${x},y:${y},` : whole
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  if (state) {
    await page.evaluate(
      ([key, data]) => localStorage.setItem(key, JSON.stringify({ v: 1, data })),
      [STATE_KEY, state] as const
    );
  }
  await unlock(page);
  await page.clock.install();
  await page.getByRole('button', { name: 'Play Gravity Flip', exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
  expect(seen).toBe(12);
}

const tag = (page: Page) => page.locator('.gf-hud-tag');
const sublabel = (page: Page) => page.locator('.stage-hud-sub');
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const cell = (page: Page, n: number) => page.locator('.gf-chooser-cell').nth(n - 1);
const saved = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.data ?? null, STATE_KEY);

/** Taps D long enough for the frame loop to see it */
async function step(page: Page): Promise<void> {
  await page.keyboard.down('d');
  await page.clock.runFor(100);
  await page.keyboard.up('d');
}

test('a run opens chambers, and entering practice asks before it ends the run', async ({ page }) => {
  await openGravityFlip(page, 2);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await expect(cell(page, 1)).toBeEnabled();
  await expect(cell(page, 2)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(heading(page, 'Practise a Chamber')).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();

  await step(page);
  await expect(tag(page)).toHaveText('CH 03/12');
  const run = await saved(page);
  expect(run.reached).toBe(3);
  expect(run.pbTime).toBeNull();
  expect(run.chamberBests.slice(0, 3)).toEqual([expect.any(Number), expect.any(Number), null]);

  // The run waits behind the chooser and the question
  await page.keyboard.press('l');
  await expect(cell(page, 3)).toBeFocused();
  await expect(cell(page, 4)).toBeDisabled();
  const time = await page.locator('.stage-hud-value').first().innerText();
  await page.clock.runFor(2000);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Leave the run?')).toBeVisible();
  await page.clock.runFor(2000);
  await expect(page.locator('.stage-hud-value').first()).toHaveText(time);
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(tag(page)).toHaveText('CH 03/12');
  await expect(sublabel(page)).toHaveText('Chamber 3/12');

  await page.keyboard.press('l');
  await cell(page, 2).click();
  await page.getByRole('button', { name: 'Start Practice' }).click();
  await expect(sublabel(page)).toHaveText('Practice · Chamber 2');
});

test('practice retries with one key and never touches the best run', async ({ page }) => {
  const ghost = [[0, 84, 476]];
  await openGravityFlip(page, 12, { pbTime: 50, ghost });
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ v: 1, data: 50 })), BEST_KEY);
  const bestBefore = await page.evaluate((key) => localStorage.getItem(key), BEST_KEY);

  // An old save with a finished run has every chamber open
  await page.keyboard.press('l');
  await expect(cell(page, 12)).toBeEnabled();
  await cell(page, 4).click();
  await expect(page.locator('.stage-hud-value').first()).toHaveText('0.0s');
  await step(page);
  await expect(heading(page, 'Chamber 4 Cleared')).toBeVisible();
  await expect(page.getByText('New Chamber Best')).toBeVisible();

  // A last flip does not press a button, but the wait is short
  const again = page.getByRole('button', { name: 'Again (Space)' });
  await expect(again).toBeDisabled();
  await page.keyboard.press('Space');
  await expect(heading(page, 'Chamber 4 Cleared')).toBeVisible();
  await page.clock.runFor(600);
  await expect(again).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(heading(page, 'Chamber 4 Cleared')).toBeHidden();
  await expect(sublabel(page)).toHaveText('Practice · Chamber 4');

  // R does not wait
  await step(page);
  await expect(heading(page, 'Chamber 4 Cleared')).toBeVisible();
  await page.keyboard.press('r');
  await expect(heading(page, 'Chamber 4 Cleared')).toBeHidden();

  await step(page);
  await page.clock.runFor(600);
  await page.getByRole('button', { name: 'Next Chamber' }).click();
  await expect(sublabel(page)).toHaveText('Practice · Chamber 5');

  const state = await saved(page);
  expect(state.pbTime).toBe(50);
  expect(state.ghost).toEqual(ghost);
  expect(state.chamberBests[3]).toBeGreaterThan(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), BEST_KEY)).toBe(bestBefore);

  await page.keyboard.press('l');
  await page.getByRole('button', { name: 'Play a Run' }).click();
  await expect(tag(page)).toHaveText('CH 01/12');
  await expect(sublabel(page)).toHaveText('Chamber 1/12');
  await expect(page.locator('.stage-container')).toContainText('PB 50.0s');
  await expect(page.locator('.stage-best-pill')).toContainText('50.0s');
});

test('leaving practice and locking it lose nothing', async ({ page }) => {
  await openGravityFlip(page, 0, { pbTime: null, ghost: [], reached: 6 });
  await page.keyboard.press('l');
  await cell(page, 6).click();
  await step(page);

  await page.keyboard.press('Alt+c');
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sublabel(page)).toHaveText('Practice · Chamber 6');

  await page.locator('.stage-header').getByRole('button', { name: /back/i }).click();
  await expect(page.getByRole('button', { name: 'Play Gravity Flip', exact: true })).toBeVisible();
});

for (const [width, height] of [
  [360, 640],
  [740, 360],
]) {
  test.describe(`touch ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('the chooser and the practice result fit the screen', async ({ page }) => {
      await widenText(page);
      await openGravityFlip(page, 12, { pbTime: 50, ghost: [] });
      const fits = async () => {
        const box = (await page.locator('.arcade-modal:visible').boundingBox())!;
        const area = (await page.locator('.stage-container').boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(area.y);
        expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
      };
      await page.getByRole('button', { name: 'Practice', exact: true }).tap();
      await fits();
      await cell(page, 12).tap();
      await page.getByRole('button', { name: 'Move right' }).dispatchEvent('pointerdown');
      await page.clock.runFor(100);
      await expect(heading(page, 'Chamber 12 Cleared')).toBeVisible();
      await fits();
      await expect(page.getByRole('button', { name: 'Next Chamber' })).toBeHidden();
      await page.clock.runFor(600);
      await page.getByRole('button', { name: 'Again', exact: true }).tap();
      await expect(sublabel(page)).toHaveText('Practice · Chamber 12');
    });
  });
}
