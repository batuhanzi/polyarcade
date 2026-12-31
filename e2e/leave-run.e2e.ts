import { expect, test, type Page } from '@playwright/test';
import { openGame, unlock } from './helpers';

const prompt = (page: Page) => page.locator('.stage-ask-overlay');
const best = (page: Page, id: string) =>
  page.evaluate((key) => localStorage.getItem(key), `polyarcade:v1:best:${id}`);

const drawCard = (page: Page) => page.locator('[data-el="stock"]').click();
const stock = (page: Page) => page.locator('[data-el="stock-count"]');

test('R, Back and the game switcher ask before an unsaved run is lost', async ({ page }) => {
  await openGame(page, 'Pyramid Pulse');
  const full = await stock(page).innerText();
  await page.keyboard.press('r');
  await expect(prompt(page)).toHaveCount(0); // nothing to lose yet

  await drawCard(page);
  const left = await stock(page).innerText();
  expect(left).not.toBe(full);

  // A second R must not confirm, and Esc closes the prompt without pausing
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.locator('.stage-pause-overlay')).toBeHidden();
  await expect(stock(page)).toHaveText(left);

  await page.getByRole('button', { name: 'New Deal' }).click();
  await expect(prompt(page)).toBeVisible();
  await prompt(page).getByRole('button', { name: 'Keep Playing' }).click();

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await prompt(page).getByRole('button', { name: 'Keep Playing' }).click();
  await expect(stock(page)).toHaveText(left);
  await drawCard(page); // the game is running again
  await expect(stock(page)).not.toHaveText(left);

  await page.getByRole('button', { name: /^Switch game/ }).click();
  await page.getByRole('menuitem', { name: /Hex Shift/ }).click();
  await expect(prompt(page)).toBeVisible();
  await prompt(page).getByRole('button', { name: 'Keep Playing' }).click();

  await page.keyboard.press('r');
  await prompt(page).getByRole('button', { name: 'Start Over' }).click();
  await expect(stock(page)).toHaveText(full);

  await drawCard(page);
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await prompt(page).getByRole('button', { name: 'Leave' }).click();
  await expect(page.locator('.game-card').first()).toBeVisible();
});

test('locking with the prompt open closes it and keeps the run', async ({ page }) => {
  await openGame(page, 'Tile Tactics');
  await page.keyboard.press('Space');
  await expect(page.locator('.stage-container')).toContainText(/turn\s*2/i);
  await page.keyboard.press('r');
  await expect(prompt(page)).toBeVisible();
  await page.keyboard.press('Alt+c');
  await expect(prompt(page)).toHaveCount(0);
  await unlock(page);
  await expect(page.locator('.stage-pause-overlay')).toBeVisible();

  // From the pause screen: keeping the run returns to the pause screen
  await page.locator('.stage-pause-overlay').getByRole('button', { name: 'Restart' }).click();
  await prompt(page).getByRole('button', { name: 'Keep Playing' }).click();
  await expect(page.locator('.stage-pause-overlay')).toBeVisible();
  await page.keyboard.press('p');
  await expect(page.locator('.stage-container')).toContainText(/turn\s*2/i);
});

test('Geo Merge asks on R, and Ricochet Dash keeps the score of an abandoned run', async ({
  page,
}) => {
  const score = () => page.locator('.stage-hud-value').first().innerText();
  await openGame(page, 'Geo Merge');
  const box = (await page.locator('.stage-container').boundingBox())!;
  for (let i = 0; i < 25 && (await score()) === '0'; i++) {
    await page.mouse.click(box.x + box.width / 2 - 60, box.y + box.height / 2);
    await page.waitForTimeout(500);
  }
  expect(await score()).not.toBe('0');
  await page.keyboard.press('r');
  await expect(prompt(page)).toBeVisible();

  await openGame(page, 'Ricochet Dash');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  for (let i = 0; i < 25 && (await score()) === '0'; i++) {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 200 * Math.cos(i * 1.3), cy + 200 * Math.sin(i * 1.3), { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(800);
  }
  expect(await score()).not.toBe('0');
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await prompt(page).getByRole('button', { name: 'Leave' }).click();
  expect(await best(page, 'ricochet-dash')).toBeTruthy();
});

test('the locked games page cannot be scrolled and keeps its place', async ({ page }) => {
  await page.goto('/');
  const canScroll = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).overflowY !== 'hidden');
  expect(await canScroll()).toBe(false);
  await unlock(page);
  await page.locator('.game-card').first().hover();
  const start = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(start + 600);
  const at = await page.evaluate(() => scrollY);

  await page.keyboard.press('Alt+c');
  expect(await canScroll()).toBe(false);
  await page.mouse.move(5, 400);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(at);
  await unlock(page);
  expect(await page.evaluate(() => scrollY)).toBe(at);
});

test('a prompt taller than a sideways phone can be scrolled to its buttons', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 300 });
  await openGame(page, 'Orbit Swarm');
  await page.evaluate(() => {
    const overlay = document.querySelector<HTMLElement>('.stage-container .arcade-overlay')!;
    overlay.hidden = false;
    const modal = overlay.querySelector<HTMLElement>('.arcade-modal')!;
    modal.style.minHeight = '400px';
  });
  const overlay = page.locator('.stage-container .arcade-overlay').first();
  expect(await overlay.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(
    await overlay.evaluate(
      (el) => el.querySelector('.arcade-modal')!.getBoundingClientRect().top - el.getBoundingClientRect().top
    )
  ).toBeGreaterThanOrEqual(0);
});
