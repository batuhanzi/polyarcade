import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock } from './helpers';

const square = (page: Page, name: string) => page.locator(`[data-sq="${name}"]`);
const moves = (page: Page) => page.locator('.bd-move');
const status = (page: Page) => page.locator('.bd-status');

/** Opens Chess on a saved game, so results do not depend on what the computer plays. */
async function openSaved(page: Page, line: string, color: 1 | -1, level = 3): Promise<void> {
  await page.addInitScript(
    (data) => {
      const key = 'polyarcade:v1:state:chess';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    },
    { v: 1, level, color, moves: line ? line.split(' ') : [] }
  );
  await openGame(page, 'Chess');
}

async function drag(page: Page, from: string, to: string): Promise<void> {
  const a = (await square(page, from).boundingBox())!;
  const b = (await square(page, to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

test('Chess: choose a level and colour, play, leave and carry on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openGame(page, 'Chess');
  await page.getByRole('button', { name: /Steady/ }).click();
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();

  await square(page, 'e2').click();
  await expect(page.locator('.ch-sq.is-target')).toHaveCount(2);
  await square(page, 'e5').click(); // not legal: only clears the selection
  await expect(page.locator('.ch-sq.is-target')).toHaveCount(0);
  await expect(moves(page)).toHaveCount(0);

  await drag(page, 'e2', 'e4');
  await expect(moves(page).first()).toHaveText('e4');
  await expect(moves(page)).toHaveCount(2);
  await expect(status(page)).toHaveText('Your move');
  const reply = await moves(page).nth(1).textContent();

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Chess', exact: true }).click();
  await expect(moves(page)).toHaveText(['e4', reply!]);
  await expect(page.locator('.bd-side').first()).toContainText('Steady');
  expect(errors).toEqual([]);
});

test('Chess: playing Black turns the board and the computer opens', async ({ page }) => {
  await openGame(page, 'Chess');
  await page.getByRole('button', { name: 'Black', exact: true }).click();
  await page.getByRole('button', { name: 'Start Game', exact: true }).click();
  await expect(moves(page)).toHaveCount(1);
  const own = (await square(page, 'e8').boundingBox())!;
  const theirs = (await square(page, 'e1').boundingBox())!;
  expect(own.y).toBeGreaterThan(theirs.y);
});

test('Chess: a win records the level, and the game can be reviewed', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6', 1);
  await square(page, 'h5').click();
  await square(page, 'f7').click();
  await expect(page.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  const best = await page.evaluate(() => localStorage.getItem('polyarcade:v1:best:chess'));
  expect(JSON.parse(best!).data).toBe(3);

  await page.getByRole('button', { name: 'Review Game' }).click();
  await expect(moves(page).last()).toHaveText('Qxf7#');
  await page.keyboard.press('ArrowLeft');
  await expect(status(page)).toHaveText('Looking back: move 6 of 7');
  await expect(square(page, 'h5')).toHaveAttribute('aria-label', 'h5, white queen');
  await page.getByRole('button', { name: 'First position' }).click();
  await expect(square(page, 'd1')).toHaveAttribute('aria-label', 'd1, white queen');
  await page.getByRole('button', { name: 'Nc6' }).click();
  await expect(square(page, 'c6')).toHaveAttribute('aria-label', 'c6, black knight');
  await page.getByRole('button', { name: 'Latest position' }).click();
  await expect(status(page)).toHaveText('Checkmate. You win!');

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await expect(page.locator('.game-card', { hasText: 'Chess' })).toContainText('Level 3');
});

test('Chess: Esc clears a selected piece before it pauses', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5', 1);
  await square(page, 'd2').click();
  await expect(square(page, 'd2')).toHaveClass(/is-selected/);
  await page.keyboard.press('Escape');
  await expect(square(page, 'd2')).not.toHaveClass(/is-selected/);
  await expect(pauseOverlay(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(pauseOverlay(page)).toBeVisible();
});

test('Chess: promotion asks which piece, and Esc takes the choice back', async ({ page }) => {
  await openSaved(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6', 1, 1);
  await square(page, 'b7').click();
  await square(page, 'a8').click();
  await expect(page.getByRole('heading', { name: 'Promote your pawn' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pauseOverlay(page)).toBeHidden();
  await expect(moves(page)).toHaveCount(8);

  await square(page, 'a8').click();
  await page.getByRole('button', { name: 'white knight', exact: true }).click();
  await expect(moves(page).nth(8)).toHaveText('bxa8=N');
  await expect(moves(page)).toHaveCount(10);
});

test('Chess: Cancel takes a dragged promotion back', async ({ page }) => {
  await openSaved(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6', 1, 1);
  const pieces = page.locator('.ch-piece');
  const layout = () => pieces.evaluateAll((els) => els.map((e) => (e as HTMLElement).style.cssText).sort());
  const before = await layout();
  await drag(page, 'b7', 'a8');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.ch-promote')).toHaveCount(0);
  await expect(moves(page)).toHaveCount(8);
  await expect(status(page)).toHaveText('Your move');
  await expect(page.locator('.ch-piece.is-dragging')).toHaveCount(0);
  expect(await layout()).toEqual(before);

  // The pawn stays selected, and any other move can be made instead
  await expect(square(page, 'b7')).toHaveClass(/is-selected/);
  await drag(page, 'g1', 'f3');
  await expect(moves(page).nth(8)).toHaveText('Nf3');
});

test.describe('on touch', () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [[360, 640], [740, 360]]) {
    test(`Chess: a promotion can be cancelled by touch at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openSaved(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6', 1, 1);
      await square(page, 'b7').tap();
      await square(page, 'a8').tap();
      const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
      for (const btn of [...(await page.locator('.ch-promote button').all()), cancel]) {
        await expect(btn).toBeInViewport({ ratio: 1 });
      }
      await cancel.tap();
      await expect(page.locator('.ch-promote')).toHaveCount(0);
      await expect(moves(page)).toHaveCount(8);
      await expect(square(page, 'b7')).toHaveAttribute('aria-label', 'b7, white pawn');

      await square(page, 'a8').tap();
      await page.getByRole('button', { name: 'white queen', exact: true }).tap();
      await expect(moves(page).nth(8)).toHaveText('bxa8=Q');
    });
  }
});

test('Chess: R asks before ending a game, and a second R is not a yes', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5', 1);
  const prompt = page.getByRole('heading', { name: 'Start a new game?' });
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(moves(page)).toHaveCount(2);
  await page.keyboard.press('r');
  await page.locator('.arcade-modal').getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible();
});

test('Chess: locking while the computer thinks resumes its move afterwards', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5', 1, 5);
  await square(page, 'g1').click();
  await square(page, 'f3').click();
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

test('Chess: can be played from the keyboard', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5', 1);
  await square(page, 'e2').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(square(page, 'd2')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(square(page, 'd4')).toHaveClass(/is-target/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(moves(page).nth(2)).toHaveText('d4');
});

for (const [width, height] of [[360, 640], [740, 360]]) {
  test(`Chess: everything is reachable at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openGame(page, 'Chess');
    const start = page.getByRole('button', { name: 'Start Game', exact: true });
    await expect(start).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'White', exact: true }).click();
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
    await square(page, 'e2').click();
    await square(page, 'e4').click();
    await expect(moves(page)).toHaveCount(2);
  });
}
