import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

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
    await widenText(page);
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

const button = (page: Page, name: string) => page.locator('.bd-nav').getByRole('button', { name, exact: true });
const answer = (page: Page, name: string) =>
  page.locator('.arcade-modal').getByRole('button', { name, exact: true });
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('polyarcade:v1:state:chess')!).data);
const bestLevel = (page: Page) => page.evaluate(() => localStorage.getItem('polyarcade:v1:best:chess'));

test('Chess: taking back asks once, makes a practice game, and its win does not count', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 a2a3 a7a6', 1);
  await button(page, 'Previous move').click(); // also works while looking back
  await button(page, 'Take Back').click();
  await expect(page.locator('.ch-root .arcade-modal')).toContainText('practice game');
  await answer(page, 'Cancel').click();
  await expect(moves(page)).toHaveCount(8);
  await button(page, 'Take Back').click();
  await answer(page, 'Take Back').click();
  await expect(moves(page)).toHaveCount(6);
  await expect(status(page)).toHaveText('Your move');
  await expect(page.locator('.bd-side').last()).toContainText('Practice game');

  // The mark survives leaving the game
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Chess', exact: true }).click();
  await expect(moves(page)).toHaveCount(6);
  await square(page, 'h5').click();
  await square(page, 'f7').click();
  await expect(page.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(page.locator('.ch-root .arcade-modal')).toContainText('practice game, so it does not count');
  await expect(page.locator('.arcade-badge-best')).toHaveCount(0);
  expect(await bestLevel(page)).toBeNull();

  // From the review, without asking again, and back to the first move
  await answer(page, 'Review Game').click();
  await page.keyboard.press('z');
  await expect(moves(page)).toHaveCount(6);
  await expect(status(page)).toHaveText('Your move');
  for (const left of [4, 2, 0]) {
    await button(page, 'Take Back').click();
    await expect(moves(page)).toHaveCount(left);
  }
  await expect(button(page, 'Take Back')).toBeDisabled();
  await expect(button(page, 'Resign')).toBeDisabled();
  await button(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveCount(0);
});

test('Chess: a move taken back while the computer thinks gets no late reply', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openSaved(page, 'e2e4', -1, 5);
  await square(page, 'a7').click();
  await square(page, 'a6').click();
  await button(page, 'Take Back').click();
  await answer(page, 'Take Back').click();
  await page.waitForTimeout(3000);
  await expect(moves(page)).toHaveText(['e4']); // the computer's opening move stays
  await expect(status(page)).toHaveText('Your move');
  await expect(button(page, 'Take Back')).toBeDisabled();
  await square(page, 'e7').click();
  await square(page, 'e5').click();
  await expect(moves(page)).toHaveCount(3, { timeout: 8000 });
  expect(errors).toEqual([]);
});

test('Chess: a taken back promotion is a pawn again', async ({ page }) => {
  await openSaved(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6 b7a8n h6h5', 1, 1);
  await button(page, 'Take Back').click();
  await answer(page, 'Take Back').click();
  await expect(square(page, 'b7')).toHaveAttribute('aria-label', 'b7, white pawn');
  await expect(square(page, 'a8')).toHaveAttribute('aria-label', 'a8, black rook');
  await square(page, 'b7').click();
  await square(page, 'a8').click();
  await page.keyboard.press('z'); // the open choice comes first
  await expect(moves(page)).toHaveCount(8);
  await page.getByRole('button', { name: 'white queen', exact: true }).click();
  await expect(moves(page).nth(8)).toHaveText('bxa8=Q');
});

test('Chess: resigning asks, counts as a loss, and the record is on the New Game card', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5', 1);
  await button(page, 'Resign').click();
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Your move');
  await button(page, 'Resign').click();
  await answer(page, 'Resign').click();
  await expect(page.getByRole('heading', { name: 'The computer wins' })).toBeVisible();
  await answer(page, 'Review Game').click();
  await expect(status(page)).toHaveText('You resigned. The computer wins');
  await expect(button(page, 'Resign')).toBeDisabled();

  // Loading the finished game again does not count it twice
  await page.reload();
  await unlock(page);
  await page.getByRole('button', { name: 'Play Chess', exact: true }).click();
  await expect(status(page)).toHaveText('You resigned. The computer wins');
  // Nor does playing on from it, and the loss stays
  await button(page, 'Take Back').click();
  await expect(page.locator('.ch-root .arcade-modal')).toContainText('you already have stays');
  await answer(page, 'Take Back').click();
  await square(page, 'd2').click();
  await square(page, 'd4').click();
  await expect(moves(page)).toHaveCount(2);
  await button(page, 'Resign').click();
  await answer(page, 'Resign').click();
  await answer(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveText(['1 lost']);
  await expect(page.getByRole('button', { name: /Steady/ })).toContainText('1 lost');
  expect((await saved(page)).record[2]).toEqual([0, 0, 1]);
  await answer(page, 'Start Game').click();
  await expect(button(page, 'Resign')).toBeDisabled();
  await button(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveText(['1 lost']);
});

test('Chess: a win and a draw count, a game left for a new one does not', async ({ page }) => {
  await openSaved(page, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6', 1);
  await square(page, 'h5').click();
  await square(page, 'f7').click();
  await answer(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveText(['1 won']);

  // One move before the position comes up for the third time
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.evaluate(() => {
    const key = 'polyarcade:v1:state:chess';
    const { record } = JSON.parse(localStorage.getItem(key)!).data;
    const moves = 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'.split(' ').slice(0, 7);
    const data = { v: 1, level: 3, color: -1, moves, record };
    localStorage.setItem(key, JSON.stringify({ v: 1, data }));
  });
  await page.getByRole('button', { name: 'Play Chess', exact: true }).click();
  await square(page, 'f6').click();
  await square(page, 'g8').click();
  await expect(page.getByRole('heading', { name: 'Draw' })).toBeVisible();
  await answer(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveText(['1 won · 1 drawn']);

  await page.getByRole('button', { name: 'White', exact: true }).click();
  await answer(page, 'Start Game').click();
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await button(page, 'New Game').click();
  await answer(page, 'New Game').click();
  await expect(page.locator('.bd-level-note')).toHaveText(['1 won · 1 drawn']);
});

test.describe('buttons on touch', () => {
  test.use({ hasTouch: true });
  for (const [width, height, board] of [[360, 640, 344], [740, 360, 299], [412, 732, 396], [412, 860, 396], [768, 1024, 0]]) {
    test(`Chess: take back and resign fit at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await widenText(page);
      await openSaved(page, 'e2e4 e7e5 g1f3 b8c6', 1);
      const nav = (await page.locator('.bd-nav').boundingBox())!;
      for (const btn of await page.locator('.bd-nav button').all()) {
        await expect(btn).toBeInViewport({ ratio: 1 });
        const box = (await btn.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(37.9);
        expect(box.height).toBeGreaterThanOrEqual(37.9);
        expect(box.x + box.width).toBeLessThanOrEqual(nav.x + nav.width + 0.5);
        expect(await btn.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      expect((await page.locator('.bd-moves').boundingBox())!.height).toBeGreaterThan(50);
      if (board) expect((await page.locator('.bd-board').boundingBox())!.width).toBeGreaterThanOrEqual(board);
      await button(page, 'Take Back').tap();
      await answer(page, 'Take Back').tap();
      await expect(moves(page)).toHaveCount(2);
      await button(page, 'Resign').tap();
      await answer(page, 'Resign').tap();
      await expect(page.getByRole('heading', { name: 'The computer wins' })).toBeVisible();
    });
  }
});
