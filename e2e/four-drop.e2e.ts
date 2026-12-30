import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

const column = (page: Page, n: number) => page.locator(`[data-col="${n - 1}"]`);
const moves = (page: Page) => page.locator('.bd-move');
const status = (page: Page) => page.locator('.bd-status');
const discs = (page: Page) => page.locator('.bd-board .fd-layer:first-child .fd-disc');
const heading = (page: Page, name: string) => page.getByRole('heading', { name });

/** Opens a saved game (columns 1-7), so results do not depend on what the computer plays. */
async function openSaved(page: Page, line: string, color: 1 | -1, level = 3, match?: number[]): Promise<void> {
  await page.addInitScript(
    (data) => {
      const key = 'polyarcade:v1:state:four-drop';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    },
    { v: 1, level, color, moves: [...line].map((c) => Number(c) - 1), match }
  );
  await openGame(page, 'Four Drop');
}

test('Four Drop: choose a level, play, leave and carry on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openGame(page, 'Four Drop');
  await page.getByRole('button', { name: /Steady/ }).click();
  await page.getByRole('button', { name: 'Yellow', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();

  // The disc that would land is shown first, at the bottom of the column
  await column(page, 4).hover();
  const ghost = (await page.locator('.fd-ghost .fd-cell').boundingBox())!;
  const board = (await page.locator('.bd-board').boundingBox())!;
  expect(board.width / board.height).toBeCloseTo(7 / 6, 1);
  expect(ghost.x + ghost.width / 2).toBeCloseTo(board.x + board.width / 2, 0);
  expect(ghost.y + ghost.height).toBeCloseTo(board.y + board.height, 0);

  await column(page, 4).click({ position: { x: 5, y: 5 } }); // anywhere in the column
  await expect(moves(page).first()).toHaveText('4');
  await expect(column(page, 4)).toHaveAttribute('aria-label', /^Column 4, 1 of 6. From the bottom: yellow/);
  await expect(moves(page)).toHaveCount(2);
  const reply = (await moves(page).nth(1).textContent())!;
  await expect(status(page)).toHaveText(`Computer played ${reply}. Your move`);

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Four Drop', exact: true }).click();
  await expect(moves(page)).toHaveText(['4', reply]);
  await expect(discs(page)).toHaveCount(2);
  await expect(page.locator('.bd-side').first()).toContainText('Steady');
  expect(errors).toEqual([]);
});

test('Four Drop: playing Purple, the computer opens', async ({ page }) => {
  await openGame(page, 'Four Drop');
  await page.getByRole('button', { name: 'Purple', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();
  await expect(moves(page)).toHaveCount(1);
  await expect(discs(page).first()).toHaveClass(/is-yellow/);
  await column(page, 1).click();
  await expect(discs(page).nth(1)).toHaveClass(/is-purple/);
});

test('Four Drop: a win records the level, and the game can be reviewed', async ({ page }) => {
  await openSaved(page, '121213', 1);
  await column(page, 1).click();
  await expect(page.locator('.fd-win')).toHaveCount(4);
  await expect(heading(page, 'You win!')).toBeHidden(); // the line is seen first
  await expect(heading(page, 'You win!')).toBeVisible({ timeout: 2000 });
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  const best = await page.evaluate(() => localStorage.getItem('polyarcade:v1:best:four-drop'));
  expect(JSON.parse(best!).data).toBe(3);

  await page.getByRole('button', { name: 'Review Game' }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toHaveText('Looking back: move 6 of 7');
  await expect(discs(page)).toHaveCount(6);
  await expect(page.locator('.fd-win')).toHaveCount(0);
  await page.getByRole('button', { name: 'First position' }).click();
  await expect(discs(page)).toHaveCount(0);
  await moves(page).nth(1).click();
  await expect(discs(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Latest position' }).click();
  await expect(status(page)).toHaveText('Four in a row. You win!');

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await expect(page.locator('.game-card', { hasText: 'Four Drop' })).toContainText('Level 3');
  await page.getByRole('button', { name: 'Play Four Drop', exact: true }).click();
  await expect(discs(page)).toHaveCount(7); // still there to review
  await expect(page.locator('.fd-win')).toHaveCount(4);
});

test('Four Drop: a loss is not recorded', async ({ page }) => {
  await openSaved(page, '1212324', 1); // Purple to move wins in column 2
  await expect(heading(page, 'The computer wins')).toBeVisible({ timeout: 5000 });
  expect(await page.evaluate(() => localStorage.getItem('polyarcade:v1:best:four-drop'))).toBeNull();
});

test('Four Drop: pausing right after the last disc keeps one result prompt', async ({ page }) => {
  await openSaved(page, '121213', 1);
  await column(page, 1).click();
  await page.keyboard.press('Escape');
  await expect(pauseOverlay(page)).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(heading(page, 'You win!')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(heading(page, 'You win!')).toBeVisible({ timeout: 2000 });
  await page.waitForTimeout(1200);
  await expect(heading(page, 'You win!')).toHaveCount(1);
});

test('Four Drop: R right after the last disc opens a new game without the old result', async ({ page }) => {
  await openSaved(page, '121213', 1);
  await column(page, 1).click();
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(heading(page, 'You win!')).toHaveCount(0);
});

test('Four Drop: the game ending closes the question about a new game', async ({ page }) => {
  await openSaved(page, '121232', 1);
  await column(page, 7).click(); // the computer now wins in column 2
  await page.keyboard.press('r');
  await expect(heading(page, 'Start a new game?')).toBeVisible();
  await expect(heading(page, 'The computer wins')).toBeVisible({ timeout: 5000 });
  await expect(heading(page, 'Start a new game?')).toHaveCount(0);
});

test('Four Drop: a full column does nothing, and number keys drop discs', async ({ page }) => {
  await openSaved(page, '111111', 1);
  await expect(column(page, 1)).toHaveAttribute('aria-label', /^Column 1, full/);
  await column(page, 1).hover();
  await expect(page.locator('.fd-ghost')).toBeHidden();
  await column(page, 1).click();
  await page.keyboard.press('1');
  await expect(moves(page)).toHaveCount(6);
  await expect(status(page)).toHaveText('Computer played 1. Your move');
  await page.keyboard.press('7');
  await expect(moves(page).nth(6)).toHaveText('7');
  await expect(moves(page)).toHaveCount(8);
});

test('Four Drop: using the board while looking back returns to the game', async ({ page }) => {
  await openSaved(page, '4433', 1);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(discs(page)).toHaveCount(2);
  await column(page, 6).click();
  await expect(discs(page)).toHaveCount(4);
  await expect(moves(page)).toHaveCount(4);
  await expect(status(page)).toHaveText('Computer played 3. Your move');
});

test('Four Drop: R asks before ending a game, and a second R is not a yes', async ({ page }) => {
  await openSaved(page, '4433', 1);
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(heading(page, 'Start a new game?')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heading(page, 'Start a new game?')).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();
  await expect(moves(page)).toHaveCount(4);
  await page.keyboard.press('r');
  await page.locator('.arcade-modal').getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible();
});

test('Four Drop: locking while the computer thinks resumes its move afterwards', async ({ page }) => {
  await openSaved(page, '4444', 1, 5);
  await column(page, 3).click();
  await expect(status(page)).toHaveText('Computer is thinking…');
  await page.keyboard.press('Alt+c');
  await expect(page.locator('#calc-layer')).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(moves(page)).toHaveCount(5);
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(moves(page)).toHaveCount(6, { timeout: 8000 });
});

test('Four Drop: can be played from the keyboard', async ({ page }) => {
  await openSaved(page, '4433', 1);
  await expect(page.locator('.fd-col[tabindex="0"]')).toHaveCount(1);
  await column(page, 4).focus();
  await page.keyboard.press('ArrowRight');
  await expect(column(page, 5)).toBeFocused();
  await expect(page.locator('.fd-ghost')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(moves(page).nth(4)).toHaveText('5');
  await expect(moves(page)).toHaveCount(6);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(moves(page).nth(6)).toHaveText('6');
  await expect(column(page, 6)).toBeFocused();
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('Four Drop: a tap drops one disc and leaves no preview behind', async ({ page }) => {
    await openSaved(page, '4433', 1);
    await column(page, 7).tap();
    await expect(moves(page).nth(4)).toHaveText('7');
    await expect(moves(page)).toHaveCount(6);
    await expect(page.locator('.fd-ghost')).toBeHidden();
  });
});

for (const [width, height] of [[360, 640], [740, 360]]) {
  test(`Four Drop: everything is reachable at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await widenText(page);
    await openGame(page, 'Four Drop');
    const start = page.getByRole('button', { name: 'Start Game', exact: true });
    await expect(start).toBeInViewport({ ratio: 1 });
    await start.click();
    const stage = (await page.locator('.stage-container').boundingBox())!;
    for (const sel of ['.bd-board', '.bd-nav', '.bd-moves', '.bd-status', '[data-el="bottom"]']) {
      const box = (await page.locator(sel).boundingBox())!;
      expect(box.height, sel).toBeGreaterThan(19);
      expect(box.x, sel).toBeGreaterThanOrEqual(stage.x);
      expect(box.y, sel).toBeGreaterThanOrEqual(stage.y);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height);
    }
    await column(page, 7).click();
    await expect(moves(page)).toHaveCount(2);
  });
}

const wins = (page: Page) => page.locator('.bd-wins'); // computer, then player
const card = (page: Page) => page.locator('.fd-root .arcade-modal');
const best = (page: Page) => page.evaluate(() => localStorage.getItem('polyarcade:v1:best:four-drop'));

test('Four Drop: best of three goes on after leaving before the result shows', async ({ page }) => {
  await openSaved(page, '121213', 1, 3, []);
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 0']);
  await column(page, 1).click();
  await expect(page.locator('.fd-win')).toHaveCount(4);
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Four Drop', exact: true }).click();
  await expect(heading(page, 'You win game 1!')).toBeVisible();
  await expect(page.locator('.arcade-badge-best')).toHaveCount(0);
  expect(await best(page)).toBeNull();

  await card(page).getByRole('button', { name: 'Next Game' }).click();
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 1']);
  await expect(discs(page)).toHaveCount(1); // the computer opens as Yellow
  await column(page, 7).click();
  await expect(discs(page).nth(1)).toHaveClass(/is-purple/);

  await openGame(page, 'Four Drop'); // reloads the page
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 1']);
  await page.keyboard.press('r');
  await expect(page.getByText('The match you are playing now will be lost.')).toBeVisible();
});

test('Four Drop: winning the match records the level, and the next card starts with it', async ({ page }) => {
  await openSaved(page, '121213', 1, 3, [1, -1]);
  await column(page, 1).click();
  await expect(heading(page, 'You win the match!')).toBeVisible({ timeout: 2000 });
  await expect(card(page)).toContainText('Match score: you 2, computer 1.');
  expect(JSON.parse((await best(page))!).data).toBe(3);
  await card(page).getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: 'Best of three' })).toHaveAttribute('aria-pressed', 'true');
});

test('Four Drop: R right after a game of a match asks once, and no returns to the result', async ({ page }) => {
  await openSaved(page, '121213', 1, 3, []);
  await column(page, 1).click();
  await page.keyboard.press('r');
  await expect(heading(page, 'Start a new game?')).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(heading(page, 'You win game 1!')).toHaveCount(0); // the result waits for the answer
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(heading(page, 'You win game 1!')).toBeVisible();
});
