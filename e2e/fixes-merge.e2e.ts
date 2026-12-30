import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

interface HexSave {
  board: number[];
  score: number;
  moves: number;
}

const stored = <T>(page: Page, key: string): Promise<T> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(`polyarcade:v1:${k}`) ?? 'null')?.data, key);
const hexSave = (page: Page) => stored<HexSave>(page, 'state:hex-shift');
const hexBest = (page: Page) => stored<number | undefined>(page, 'best:hex-shift');

const openHexWith = async (page: Page, data: object): Promise<void> => {
  await page.goto('/');
  await page.evaluate(
    (d) => localStorage.setItem('polyarcade:v1:state:hex-shift', JSON.stringify({ v: 1, data: d })),
    data
  );
  await openGame(page, 'Hex Shift');
};

/** An old save (no random state) where the only merge locks the board */
const almostLocked = (): object => {
  const board: number[] = [];
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      if (Math.abs(q + r) <= 2) board.push([16, 32, 64][(q - r + 6) % 3]);
    }
  }
  board[0] = 1024;
  board[1] = 1024;
  board[2] = 8;
  return { version: 1, board, score: 500, moves: 9, reached2048: true, undoSnapshot: null };
};

test('Hex Shift: the same move after an undo brings the same tile, also after a reload', async ({ page }) => {
  await openGame(page, 'Hex Shift');
  for (const key of 'qweasdqweasd') await page.keyboard.press(key);
  for (let round = 0; round < 4; round++) {
    const { moves } = await hexSave(page);
    let used = '';
    for (const key of 'aqwesd') {
      await page.keyboard.press(key);
      used = key;
      if ((await hexSave(page)).moves > moves) break;
    }
    const after = await hexSave(page);
    expect(after.moves).toBe(moves + 1);
    await page.keyboard.press('z');
    expect((await hexSave(page)).moves).toBe(moves);
    if (round % 2) await openGame(page, 'Hex Shift');
    await page.keyboard.press(used);
    expect((await hexSave(page)).board).toEqual(after.board);
  }
});

test('Hex Shift: the best counts when the player leaves, not on every move', async ({ page }) => {
  await openGame(page, 'Hex Shift');
  for (let i = 0; i < 10; i++) for (const key of 'qweasd') await page.keyboard.press(key);
  const { score } = await hexSave(page);
  expect(score).toBeGreaterThan(0);
  expect(await hexBest(page)).toBeUndefined();
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await expect.poll(() => hexBest(page)).toBe(score);
});

test('Hex Shift: points undone on the game-over card do not count, and a closed tab keeps the best', async ({
  page,
}) => {
  await openHexWith(page, almostLocked());
  const card = page.getByRole('heading', { name: 'No Moves Left' });
  const badge = page.getByText('New Personal Best');
  const lock = async () => {
    for (const key of 'qweasd') {
      if (!(await card.isVisible())) await page.keyboard.press(key);
    }
    await expect(card).toBeVisible();
    await expect(badge).toBeVisible();
  };
  await lock();
  await page.getByRole('button', { name: 'Undo Last Move' }).click();
  await expect(card).toBeHidden();
  expect(await hexBest(page)).toBeUndefined();

  await lock();
  const { score } = await hexSave(page);
  expect(score).toBe(500 + 2048);
  await openGame(page, 'Hex Shift');
  await expect(badge).toBeVisible();
  expect(await hexBest(page)).toBeUndefined();
  await page.getByRole('button', { name: 'Play Again' }).click();
  expect(await hexBest(page)).toBe(score);
});

test('Geo Merge: Space cannot skip the result right after the game ends', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 640 }); // Small, so it draws fast
  await page.clock.install();
  await openGame(page, 'Geo Merge');
  const card = page.getByRole('heading', { name: 'Container Overflow' });
  // Stopped clock and fixed random numbers, so every run of this test plays the same game
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.evaluate(() => {
    let state = 12;
    Math.random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  });
  await page.keyboard.press('r');
  // About 190 drops
  for (let i = 0; i < 400 && !(await card.isVisible()); i++) {
    await page.keyboard.press('Space');
    await page.clock.runFor(460);
  }
  await expect(card).toBeVisible();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await page.clock.runFor(1100);
  await page.keyboard.press('Space');
  await expect(card).toBeHidden();
});
