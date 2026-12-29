import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

const stored = (page: Page, key: string): Promise<unknown> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(`polyarcade:v1:${k}`) ?? 'null')?.data, key);

const reopen = async (page: Page, title: string): Promise<void> => {
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: `Play ${title}`, exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
};

test('Hex Shift: R asks before discarding a game in progress', async ({ page }) => {
  await openGame(page, 'Hex Shift');
  const movesPlayed = async () => ((await stored(page, 'state:hex-shift')) as { moves: number }).moves;
  const prompt = page.getByRole('heading', { name: 'Start a new game?' });

  await page.keyboard.press('r');
  await expect(prompt).toBeHidden();

  for (const key of 'qweasd') await page.keyboard.press(key);
  const moves = await movesPlayed();
  expect(moves).toBeGreaterThan(0);

  // A second R must not count as a yes, and neither moves nor undo may act behind the prompt
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  for (const key of 'zqweasd') await page.keyboard.press(key);
  await expect(prompt).toBeVisible();
  expect(await movesPlayed()).toBe(moves);

  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(prompt).toBeHidden();
  expect(await movesPlayed()).toBe(moves);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'New Game' }).click();
  expect(await movesPlayed()).toBe(0);
});

test('PolyHand: R asks before discarding a run, and keeps its score', async ({ page }) => {
  await openGame(page, 'PolyHand');
  const handsPlayed = async () =>
    ((await stored(page, 'state:polyhand')) as { handsPlayed: number } | undefined)?.handsPlayed;
  const prompt = page.getByRole('heading', { name: 'Start a new run?' });

  await page.locator('.ph-hand .ph-card').first().click();
  await page.keyboard.press('Enter');
  await expect.poll(handsPlayed).toBe(1);

  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('1');
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('.ph-toolbar')).toContainText('0 / 5 selected');
  expect(await handsPlayed()).toBe(1);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'New Run' }).click();
  expect(await handsPlayed()).toBe(0);
  expect(await stored(page, 'best:polyhand')).toBeGreaterThan(0);
});

test('Grid Duel: leaving keeps the match and the score', async ({ page }) => {
  test.slow();
  await openGame(page, 'Grid Duel');
  const place = async (): Promise<void> => {
    await expect(page.locator('.gd-turn-player')).toBeVisible();
    await page.locator('.gd-cell-playable').first().click();
  };
  const board = () => page.locator('.gd-cell-occupied .gd-card').evaluateAll((els) =>
    els.map((el) => el.getAttribute('title'))
  );

  // Leave mid-match: same cards on the board and in hand when we return
  await place();
  await expect(page.locator('.gd-cell-occupied')).toHaveCount(2);
  await expect(page.locator('.gd-turn-player')).toBeVisible();
  const before = await board();
  await reopen(page, 'Grid Duel');
  expect(await board()).toEqual(before);
  await expect(page.locator('.gd-hand-player .gd-card-btn')).toHaveCount(4);

  // Finish match 1, then leave: score counts and match 2 is next
  const next = page.getByRole('button', { name: 'Next Match' });
  for (let i = 0; i < 4; i++) await place();
  await expect(next).toBeVisible();
  const best = await stored(page, 'best:grid-duel');
  expect(best).toBeGreaterThan(0);
  await reopen(page, 'Grid Duel');
  await expect(page.locator('.gd-match-pill')).toContainText('Match 2/5');
  await expect(page.locator('.gd-gauntlet-pts strong')).toHaveText(
    (best as number).toLocaleString('en-US')
  );
});

test('Orbit Swarm and Prism Breaker: leaving mid-run keeps the score', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Orbit Swarm');
  await page.keyboard.down('d');
  await page.clock.runFor(5000);
  await page.keyboard.up('d');
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  expect(await stored(page, 'best:orbit-swarm')).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Play Prism Breaker', exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
  await page.keyboard.press('Space');
  await page.clock.runFor(2500);
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  expect(await stored(page, 'best:prism-breaker')).toBeGreaterThan(0);
});

test('Hex Shift: continuing past 2048 on a locked board ends the game', async ({ page }) => {
  // No two neighbours match except the 1024 pair, so merging it wins and locks the board at once
  await page.addInitScript(() => {
    const board: number[] = [];
    for (let q = -2; q <= 2; q++) {
      for (let r = -2; r <= 2; r++) {
        if (Math.abs(q + r) <= 2) board.push([16, 32, 64][(q - r + 6) % 3]);
      }
    }
    board[0] = 1024;
    board[1] = 1024;
    board[2] = 8; // Shifts up a cell in the merge, so it must differ from every neighbour
    const data = { version: 1, board, score: 500, moves: 9, reached2048: false, undoSnapshot: null };
    localStorage.setItem('polyarcade:v1:state:hex-shift', JSON.stringify({ v: 1, data }));
  });
  await openGame(page, 'Hex Shift');
  const carryOn = page.getByRole('button', { name: /continue/i });
  for (const key of 'qweasd') {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    if (await carryOn.isVisible()) break;
  }
  await carryOn.click();
  await expect(page.getByRole('heading', { name: 'No Moves Left' })).toBeVisible();
  await expect(page.getByText('New Personal Best')).toBeVisible();
  await expect(carryOn).toBeHidden();
});
