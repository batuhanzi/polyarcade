import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

const square = (page: Page, name: string) => page.locator(`[data-sq="${name}"]`);
const moves = (page: Page) => page.locator('.bd-move');
const status = (page: Page) => page.locator('.bd-status');
const counts = (page: Page) => page.locator('.rv-count');

/** Opens Reversi on a saved game, so results do not depend on what the computer plays. */
async function openSaved(page: Page, line: string, color: 1 | -1, level = 3, match?: number[]): Promise<void> {
  await page.addInitScript(
    (data) => {
      const key = 'polyarcade:v1:state:reversi';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    },
    { v: 1, level, color, moves: line.split(' ').filter(Boolean), match }
  );
  await openGame(page, 'Reversi');
}

test('Reversi: choose a level and colour, play, leave and carry on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openGame(page, 'Reversi');
  await page.getByRole('button', { name: /Steady/ }).click();
  await page.getByRole('button', { name: 'Black', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();

  await expect(page.locator('.rv-sq.is-legal')).toHaveCount(4);
  await expect(square(page, 'd3')).toHaveAttribute('aria-label', 'd3, empty, legal move');
  await square(page, 'a1').click(); // not legal: nothing happens
  await expect(moves(page)).toHaveCount(0);

  await square(page, 'd3').click();
  await expect(moves(page)).toHaveText(['d3']);
  await expect(counts(page)).toHaveText(['1', '4']);
  await expect(square(page, 'd4')).toHaveAttribute('aria-label', 'd4, black');
  await expect(page.locator('.rv-sq.is-legal')).toHaveCount(0);
  await expect(moves(page)).toHaveCount(2);
  await expect(status(page)).toHaveText('Your move');
  await expect(counts(page)).toHaveText(['3', '3']);
  const reply = await moves(page).nth(1).textContent();
  await expect(square(page, reply!)).toHaveClass(/is-last/);

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Reversi', exact: true }).click();
  await expect(moves(page)).toHaveText(['d3', reply!]);
  await expect(page.locator('.bd-side').first()).toContainText('Steady');
  expect(errors).toEqual([]);
});

test('Reversi: playing White, the computer opens and the board stays the same way up', async ({
  page,
}) => {
  await openGame(page, 'Reversi');
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();
  await expect(moves(page)).toHaveCount(1);
  await expect(status(page)).toHaveText('Your move');
  const first = (await square(page, 'a1').boundingBox())!;
  const last = (await square(page, 'h8').boundingBox())!;
  expect(first.y).toBeLessThan(last.y);
  await page.locator('.rv-sq.is-legal').first().click();
  await expect(moves(page)).toHaveCount(3);
});

test('Reversi: a win records the level, and the game can be reviewed', async ({ page }) => {
  await openSaved(page, 'f5 f6 d3 e3 f3 f4 g7 f7', 1);
  await square(page, 'f8').click();
  await expect(page.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(page.locator('.rv-root .arcade-modal')).toContainText('by 13 discs to 0');
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  const best = await page.evaluate(() => localStorage.getItem('polyarcade:v1:best:reversi'));
  expect(JSON.parse(best!).data).toBe(3);

  await page.getByRole('button', { name: 'Review Game' }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toHaveText('Looking back: move 8 of 9');
  await expect(square(page, 'f8')).toHaveAttribute('aria-label', 'f8, empty');
  await page.getByRole('button', { name: 'First position' }).click();
  await expect(counts(page)).toHaveText(['2', '2']);
  await moves(page).first().click();
  await expect(square(page, 'f5')).toHaveAttribute('aria-label', 'f5, black, last move');
  await page.getByRole('button', { name: 'Latest position' }).click();
  await expect(status(page)).toHaveText('You win!');

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await expect(page.locator('.game-card', { hasText: 'Reversi' })).toContainText('Level 3');
  // Still there to look at when the game is opened again
  await page.getByRole('button', { name: 'Play Reversi', exact: true }).click();
  await expect(moves(page)).toHaveCount(9);
  await expect(page.locator('.rv-root .arcade-modal')).toBeHidden();
});

test('Reversi: the computer passes when it has no move', async ({ page }) => {
  await openSaved(page, 'e6 f4 c3 e7 f7 g7 e8 c6 g8 b2', 1);
  await square(page, 'h7').click();
  await expect(status(page)).toHaveText('Computer has to pass. Go again');
  await expect(moves(page).last()).toHaveText('pass');
  await expect(square(page, 'h7')).toHaveClass(/is-last/);
  await page.locator('.rv-sq.is-legal').first().click();
  await expect(moves(page).nth(12)).not.toHaveText('pass');
});

test('Reversi: the player passes when they have no move, and play goes on', async ({ page }) => {
  // White has only a3, which leaves Black without a move
  await openSaved(page, 'c4 c3 c2 b2 e6 f6 a2 c5 g6 a1 c6 g7 h8 d2 e2', 1);
  await expect(status(page)).toHaveText('No legal move: you pass');
  await expect(moves(page).last()).toHaveText('pass');
  const before = await moves(page).count();
  await expect.poll(() => moves(page).count()).toBeGreaterThan(before);
});

test('Reversi: pressing the board while looking back returns to the game', async ({ page }) => {
  await openSaved(page, 'd3 c3', 1);
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toHaveText('Looking back: move 1 of 2');
  await square(page, 'c4').click(); // a legal move, but this press only returns
  await expect(status(page)).toHaveText('Your move');
  await expect(moves(page)).toHaveCount(2);
});

test('Reversi: R asks before ending a game, and a second R is not a yes', async ({ page }) => {
  await openSaved(page, 'd3 c3', 1);
  const prompt = page.getByRole('heading', { name: 'Start a new game?' });
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();
  await expect(moves(page)).toHaveCount(2);
  await page.keyboard.press('r');
  await page.locator('.arcade-modal').getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible();
});

test('Reversi: the result replaces an open restart question', async ({ page }) => {
  // Black plays g8; White then has only b1, which fills the board
  await openSaved(
    page,
    'f5 f6 c4 g5 h5 h4 f7 c5 b6 e3 f4 c3 h6 b4 c6 g7 e2 g3 a4 h7 c2 d2 h8 a5 h2 e1 b2 a2 a3 e6 ' +
      'd3 g6 e7 b5 f3 d8 a1 a7 d6 c7 a6 d7 f2 g2 h3 f1 e8 b7 a8 f8 b8 c1 b3 c8 g1 g4 d1 h1',
    1
  );
  await square(page, 'g8').click();
  await page.keyboard.press('r');
  await expect(page.getByRole('heading', { name: 'Start a new game?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(page.locator('.rv-root .arcade-modal')).toHaveCount(1);
  await page.getByRole('button', { name: 'Review Game' }).click();
  await expect(page.locator('.rv-root .arcade-modal')).toHaveCount(0);
});

test('Reversi: locking while the computer thinks resumes its move afterwards', async ({ page }) => {
  await openSaved(page, 'd3 c3', 1, 5);
  await page.locator('.rv-sq.is-legal').first().click();
  await expect(status(page)).toHaveText('Computer is thinking…');
  await page.keyboard.press('Alt+c');
  await expect(page.locator('#calc-layer')).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(moves(page)).toHaveCount(3);
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(moves(page)).toHaveCount(4, { timeout: 8000 });
});

test('Reversi: can be played from the keyboard', async ({ page }) => {
  await openSaved(page, 'd3 c3', 1);
  await expect(page.locator('.rv-sq[tabindex="0"]')).toHaveCount(1);
  await square(page, 'd3').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(square(page, 'c3')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(square(page, 'c4')).toHaveAttribute('aria-label', 'c4, empty, legal move');
  await page.keyboard.press('Space');
  await expect(moves(page).nth(2)).toHaveText('c4');
  await expect(moves(page)).toHaveCount(4);
  await expect(square(page, 'c4')).toBeFocused();
});

test('Reversi: a damaged save starts a new game', async ({ page }) => {
  await openSaved(page, 'd3 a1', 1);
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible();
});

for (const [width, height] of [[360, 640], [740, 360]]) {
  test(`Reversi: everything is reachable at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await widenText(page);
    await openGame(page, 'Reversi');
    const start = page.getByRole('button', { name: 'Start Game', exact: true });
    await expect(start).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Black', exact: true }).click();
    await start.click();
    const stage = (await page.locator('.stage-container').boundingBox())!;
    for (const sel of ['.bd-board', '.bd-nav', '.bd-moves', '.bd-status']) {
      const box = (await page.locator(sel).boundingBox())!;
      expect(box.height, sel).toBeGreaterThan(24);
      expect(box.x, sel).toBeGreaterThanOrEqual(stage.x);
      expect(box.y, sel).toBeGreaterThanOrEqual(stage.y);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height);
    }
    await square(page, 'f5').click();
    await expect(moves(page)).toHaveCount(2);
  });
}

const WIN_IN_ONE = 'f5 f6 d3 e3 f3 f4 g7 f7'; // Black takes every disc with f8
const wins = (page: Page) => page.locator('.bd-wins'); // computer, then player
const result = (page: Page) => page.locator('.rv-root .arcade-modal');
const best = (page: Page) => page.evaluate(() => localStorage.getItem('polyarcade:v1:best:reversi'));

test('Reversi: best of three goes on after leaving on the result, with colours swapped', async ({ page }) => {
  await openSaved(page, WIN_IN_ONE, 1, 3, []);
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 0']);
  await square(page, 'f8').click();
  await expect(page.getByRole('heading', { name: 'You win game 1!' })).toBeVisible();
  await expect(result(page)).toContainText('Match score: you 1, computer 0.');
  await expect(page.locator('.arcade-badge-best')).toHaveCount(0);
  expect(await best(page)).toBeNull();

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Reversi', exact: true }).click();
  await expect(result(page)).toContainText('Match score: you 1, computer 0.');
  await result(page).getByRole('button', { name: 'Review Game' }).click();
  await page.locator('.bd-nav').getByRole('button', { name: 'Next Game' }).click();
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 1']);
  await expect(page.locator('.bd-side').last().locator('.rv-disc')).toHaveClass(/is-white/);
  await expect(moves(page)).toHaveCount(1); // the computer opens as Black

  // Leaving during game 2 keeps the match, and R asks although the player has not moved
  await openGame(page, 'Reversi');
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 1']);
  await page.keyboard.press('r');
  await expect(page.getByText('The match you are playing now will be lost.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(wins(page)).toHaveText(['Wins 0', 'Wins 1']);
});

test('Reversi: winning the match records the level, and the next card starts with it', async ({ page }) => {
  await openSaved(page, WIN_IN_ONE, 1, 3, [1]);
  await square(page, 'f8').click();
  await expect(page.getByRole('heading', { name: 'You win the match!' })).toBeVisible();
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  expect(JSON.parse((await best(page))!).data).toBe(3);
  await result(page).getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: 'Best of three' })).toHaveAttribute('aria-pressed', 'true');
});

test('Reversi: R between two games asks, and saying no returns to the result', async ({ page }) => {
  await openSaved(page, `${WIN_IN_ONE} f8`, 1, 3, [-1]);
  await expect(result(page)).toContainText('Match score: you 1, computer 1.');
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(page.getByText('The match you are playing now will be lost.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await result(page).getByRole('button', { name: 'Next Game' }).click();
  await expect(wins(page)).toHaveText(['Wins 1', 'Wins 1']);
});

test('Reversi: hovering or focusing a legal square shows what it turns', async ({ page }) => {
  await openSaved(page, 'd3 c3', 1);
  const turning = page.locator('.rv-sq:has(.is-turning)');
  await square(page, 'a1').hover();
  await expect(turning).toHaveCount(0);
  await square(page, 'c4').hover();
  await expect(square(page, 'c4')).toHaveClass(/is-aimed/);
  await expect(turning).toHaveCount(1);
  await expect(turning).toHaveAttribute('data-sq', 'd4');
  await page.locator('.bd-status').hover();
  await expect(turning).toHaveCount(0);

  await page.keyboard.press('Tab');
  await square(page, 'c4').focus();
  await expect(turning).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(moves(page).nth(2)).toHaveText('c4');
  await expect(turning).toHaveCount(0);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('Reversi: the first tap shows what turns, the second plays', async ({ page }) => {
    await openSaved(page, 'd3 c3', 1);
    const aimed = page.locator('.rv-sq.is-aimed');
    await square(page, 'c4').tap();
    await expect(aimed).toHaveAttribute('data-sq', 'c4');
    await expect(status(page)).toHaveText('Tap again to place your disc');
    await expect(moves(page)).toHaveCount(2);

    const other = await page.locator('.rv-sq.is-legal:not([data-sq="c4"])').first().getAttribute('data-sq');
    await square(page, other!).tap(); // moves the preview
    await expect(aimed).toHaveAttribute('data-sq', other!);
    await square(page, 'h8').tap(); // not legal: clears it
    await expect(aimed).toHaveCount(0);
    await square(page, 'c4').tap();
    await page.locator('.bd-status').tap(); // off the board: clears it too
    await expect(aimed).toHaveCount(0);
    await expect(status(page)).toHaveText('Your move');
    await expect(moves(page)).toHaveCount(2);

    await square(page, 'c4').tap();
    await square(page, 'c4').tap();
    await expect(moves(page).nth(2)).toHaveText('c4');
    await expect(aimed).toHaveCount(0);
  });
});
