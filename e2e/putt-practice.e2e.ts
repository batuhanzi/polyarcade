import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

const KEY = 'polyarcade:v1:state:vector-putt';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tile = (page: Page, hole: number) => page.getByRole('button', { name: new RegExp(`^Hole ${hole},`) });
const tag = (page: Page) => page.locator('.vp-hud-hole-tag');
const headerBest = (page: Page) => page.locator('.stage-best-pill .stage-hud-value');
const saved = (page: Page, key: string) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.data ?? null, key);

/** On hole 1 a straight pull of 95 px drops in; needs page.clock */
const putt = async (page: Page, dx = -95, dy = 0) => {
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(640 + dx, 400 + dy, { steps: 3 });
  await page.mouse.up();
  await page.clock.runFor(5000);
};

const seed = (page: Page, holeBests: unknown[], round: number | null) =>
  page.addInitScript(
    ([key, bests, best]) => {
      if (localStorage.getItem(key as string)) return;
      localStorage.setItem(key as string, JSON.stringify({ v: 1, data: { holeBests: bests } }));
      if (best !== null) {
        localStorage.setItem('polyarcade:v1:best:vector-putt', JSON.stringify({ v: 1, data: best }));
      }
    },
    [KEY, holeBests, round] as const
  );

test('practice keeps a best per hole and leaves the round best alone', async ({ page }) => {
  await page.clock.install();
  await seed(page, [7, null, 99, 3], 25);
  await openGame(page, 'Vector Putt');
  await expect(headerBest(page)).toHaveText('25');

  await button(page, 'Practice').click();
  await expect(tile(page, 1)).toContainText('Best 7');
  await expect(tile(page, 3)).toContainText('Best –');
  await tile(page, 1).click();
  await expect(tag(page)).toHaveText('HOLE 1');
  await expect(page.locator('.stage-hud-sub')).toHaveText('Practice · Hole 1');
  await expect(headerBest(page)).toHaveText('7');

  for (let i = 0; i < 7 && !(await button(page, 'Again').isVisible()); i++) await putt(page);
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  const strokes = Number(await page.locator('.stage-score-pill .stage-hud-value').textContent());
  expect(strokes).toBeLessThan(7);
  await expect(headerBest(page)).toHaveText(String(strokes));
  expect((await saved(page, KEY)).holeBests.slice(0, 4)).toEqual([strokes, null, null, 3]);
  expect(await saved(page, 'polyarcade:v1:best:vector-putt')).toBe(25);

  await button(page, 'Next Hole').click();
  await expect(tag(page)).toHaveText('HOLE 2');

  // R starts the hole again without asking, and leaving loses nothing
  await putt(page, 0, 40);
  await page.keyboard.press('r');
  await expect(page.locator('.vp-hud-strokes')).toHaveText('Stroke 0/7');
  await expect(tag(page)).toHaveText('HOLE 2');
  await putt(page, 0, 40);
  await button(page, 'Play a Round').click();
  await expect(tag(page)).toHaveText('HOLE 1/9');
  await expect(headerBest(page)).toHaveText('25');
  await button(page, 'Back to Arcade catalog').click();
  await expect(button(page, 'Play Vector Putt')).toBeVisible();
});

test('practice asks before it ends a round, and survives the lock', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Vector Putt');
  await putt(page, 0, 40);
  await button(page, 'Practice').click();
  await page.keyboard.press('Escape');
  await expect(tile(page, 1)).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();

  await button(page, 'Practice').click();
  await tile(page, 4).click();
  await expect(page.getByRole('heading', { name: 'Leave the round?' })).toBeVisible();
  await button(page, 'Keep Playing').click();
  await expect(page.locator('.vp-hud-strokes')).toHaveText('Stroke 1/7');

  await button(page, 'Practice').click();
  await tile(page, 4).click();
  await button(page, 'Leave Round').click();
  await expect(tag(page)).toHaveText('HOLE 4');

  await putt(page, 0, 40);
  await page.keyboard.press('Alt+c');
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  await button(page, 'Resume').click();
  await expect(tag(page)).toHaveText('HOLE 4');
  await expect(page.locator('.vp-hud-strokes')).toHaveText('Stroke 1/8');
});

test('the hole list works with the keyboard', async ({ page }) => {
  await openGame(page, 'Vector Putt');
  for (const key of ['Space', 'Enter']) {
    await page.locator('.vp-hud-btn').first().focus();
    await page.keyboard.press(key);
    await expect(page.locator('.vp-picker-tile:focus')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await page.keyboard.press(key);
    await expect(page.locator('.vp-picker-tile')).toHaveCount(0);
  }
  await expect(tag(page)).toHaveText('HOLE 3');
});

test('a round shows its new hole bests on the scorecard', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  // Draw at 20 frames per second, the slowest step the game loop takes: a round is up to 70 putts
  await page.addInitScript(() => {
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 50);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await seed(page, [7, 1], null);
  await openGame(page, 'Vector Putt');
  const again = button(page, 'Play Again');
  for (let i = 0; i < 100 && !(await again.isVisible()); i++) {
    if ((await tag(page).textContent()) === 'HOLE 1/9') await putt(page);
    else await putt(page, 0, 40);
  }
  await expect(again).toBeVisible();
  const row = page.locator('.vp-card-table tbody tr').nth(2).locator('td');
  await expect(row.nth(1)).toHaveText(/^★[1-6]$/);
  await expect(row.nth(2)).toHaveText('1');
  const score = await saved(page, 'polyarcade:v1:best:vector-putt');
  await expect(headerBest(page)).toHaveText(String(score));
  await button(page, 'Practice').click();
  await expect(tile(page, 9)).toBeVisible();
});

for (const size of [
  { width: 360, height: 640 },
  { width: 740, height: 360 },
]) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('every practice button is reachable', async ({ page }) => {
      await widenText(page);
      await openGame(page, 'Vector Putt');
      await expect(button(page, 'Practice')).toBeInViewport({ ratio: 1 });
      await button(page, 'Practice').tap();
      // No hole name runs out of its tile
      const spills = await page
        .locator('.vp-picker-tile')
        .evaluateAll((tiles) => tiles.filter((t) => t.scrollWidth > t.clientWidth).length);
      expect(spills).toBe(0);
      await tile(page, 9).tap();
      await expect(tag(page)).toHaveText('HOLE 9');
      await expect(button(page, 'Holes')).toBeInViewport({ ratio: 1 });
      await expect(button(page, 'Play a Round')).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width: size.height, height: size.width });
      await expect(tag(page)).toHaveText('HOLE 9');
      await button(page, 'Play a Round').tap();
      await expect(tag(page)).toHaveText('HOLE 1/9');
    });
  });
}
