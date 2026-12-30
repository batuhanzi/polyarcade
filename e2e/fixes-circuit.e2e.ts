import { expect, test, type Page } from '@playwright/test';
import { openGame, unlock } from './helpers';

const PHONE = { width: 360, height: 640 };

async function openCircuitAt(page: Page, level: number, stars: Record<number, number>): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    (data) => localStorage.setItem('polyarcade:v1:state:circuit-pulse', JSON.stringify({ v: 1, data })),
    { version: 1, unlockedLevel: level, highestCleared: level - 1, currentLevel: level, stars }
  );
  await openGame(page, 'Circuit Pulse');
}

/** Clicks a tile of the level on screen; the numbers are the board layout of the desktop view */
async function clickTile(page: Page, cols: number, rows: number, x: number, y: number): Promise<void> {
  const box = (await page.locator('.cp-canvas-host canvas').boundingBox())!;
  const availH = box.height - 68 - 56 - 20;
  const cell = Math.min(104, Math.floor(Math.min((box.width - 68) / cols, availH / rows)));
  await page.mouse.click(
    box.x + (box.width - cell * cols) / 2 + (x + 0.5) * cell,
    box.y + 78 + (availH - cell * rows) / 2 + (y + 0.5) * cell
  );
}

const moves = (page: Page) => page.locator('.cp-stat-value').first();

test('Circuit Pulse: an undone move still counts, so trial and error costs the par star', async ({ page }) => {
  await openCircuitAt(page, 2, { 1: 2 });
  await expect(page.locator('.cp-hint-pill')).toContainText('Undo (move still counts)');
  await expect(moves(page)).toHaveText('0 / 2');
  await clickTile(page, 6, 5, 4, 1);
  await expect(moves(page)).toHaveText('1 / 2');
  await page.keyboard.press('z');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(moves(page)).toHaveText('1 / 2');

  await clickTile(page, 6, 5, 4, 1);
  await clickTile(page, 6, 5, 4, 4);
  await expect(page.getByRole('heading', { name: 'Level 2 Complete' })).toBeVisible();
  await expect(page.locator('.cp-modal-stat-val').first()).toHaveText('3');
  await expect(page.getByText('★ Par!')).toBeHidden();

  // A fresh start is a fair new try
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(moves(page)).toHaveText('0 / 2');
});

test('Circuit Pulse: a save from the old endless levels opens the new board', async ({ page }) => {
  await openCircuitAt(page, 20, { 16: 2, 17: 1 });
  await expect(page.locator('.cp-level-btn')).toContainText('Lv 20');
  await expect(moves(page)).toHaveText('0 / 7');
  await expect(page.locator('.cp-stat-value').nth(1)).toContainText('/ 4');
});

test.describe('touch', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('Circuit Pulse: the touch hint explains undo without keys or clicks', async ({ page }) => {
    await openGame(page, 'Circuit Pulse');
    const hint = page.locator('.cp-hint-pill');
    await expect(hint).toHaveText('Tap a tile to rotate it. Undone moves still count.');
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'title',
      'Undo last rotation. The move still counts.'
    );
  });

  test('Gravity Flip: the result button names no key', async ({ page }) => {
    await finishGravityFlip(page);
    await expect(page.getByRole('button', { name: 'Play Again' })).toHaveText('Play Again');
  });
});

/** Puts every exit on its spawn point, so the first step to the right clears all twelve chambers */
async function finishGravityFlip(page: Page): Promise<void> {
  let moved = 0;
  await page.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /(spawn:\{x:([^,]+),y:([^,]+),gDir:[^}]+\},exit:)\{x:[^,]+,y:[^,]+,/g,
      (_, head: string, x: string, y: string) => {
        moved++;
        return `${head}{x:${x},y:${y},`;
      }
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  await unlock(page);
  await page.clock.install();
  await page.getByRole('button', { name: 'Play Gravity Flip', exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
  expect(moved).toBe(12);
  // Held, so it reaches the frame loop like a real run
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' })));
  const heading = page.getByRole('heading', { name: 'All 12 Chambers Cleared' });
  for (let i = 0; i < 60 && !(await heading.isVisible()); i++) await page.clock.runFor(16);
  await expect(heading).toBeVisible();
}

test('Gravity Flip: a last flip does not skip the result', async ({ page }) => {
  await finishGravityFlip(page);
  const heading = page.getByRole('heading', { name: 'All 12 Chambers Cleared' });
  const again = page.getByRole('button', { name: 'Play Again (Space)' });
  await expect(again).toBeDisabled();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await page.clock.runFor(500);
  await page.keyboard.press('Space');
  await expect(heading).toBeVisible();

  await page.clock.runFor(700);
  await expect(again).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(heading).toBeHidden();
});
