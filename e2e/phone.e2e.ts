import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

const UPRIGHT = { width: 360, height: 640 };
const SIDEWAYS = { width: 740, height: 360 };

test.use({ hasTouch: true, isMobile: true });

// Phones use their own fonts, some wider than the ones on this machine
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.stage-shell, .stage-shell * { letter-spacing: 0.04em !important; }';
      document.head.append(style);
    });
  });
});

/** True if a tap in the middle of every match would reach it, not something drawn over it */
const allReachable = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll(
    (els) =>
      els.length > 0 &&
      els.every((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return top !== null && (el.contains(top) || top.contains(el));
      })
  );

test.describe('sideways', () => {
  test.use({ viewport: SIDEWAYS });

  test('the header is one short row and the More menu holds the rest', async ({ page }) => {
    await openGame(page, 'Hex Shift');
    const box = await page.locator('.stage-header').boundingBox();
    expect(box!.height).toBeLessThanOrEqual(52);
    await expect(page.getByRole('button', { name: 'Restart game' })).toBeHidden();
    await page.getByRole('button', { name: 'More options' }).click();
    for (const name of ['Show controls', 'Restart game', 'Toggle color theme']) {
      await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    }
    await page.getByRole('button', { name: 'Show controls' }).click();
    const card = page.getByRole('dialog', { name: 'Hex Shift controls' });
    await expect(card).toBeInViewport({ ratio: 1 });
    await expect(card).not.toContainText('Q W E');
    await card.getByRole('button', { name: 'Close controls' }).click();
    await expect(card).toBeHidden();
  });

  test('PolyHand: the hand and its buttons can be reached', async ({ page }) => {
    await openGame(page, 'PolyHand');
    expect(await allReachable(page, '.ph-hand .ph-card')).toBe(true);
    await page.locator('.ph-hand .ph-card').first().tap();
    for (const name of [/^Discard/, /^Play Hand/]) {
      await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    }
  });

  test('Pyramid Pulse and Grid Duel: the whole board can be tapped', async ({ page }) => {
    await openGame(page, 'Pyramid Pulse');
    expect(await allReachable(page, '.pp-pyramid .pp-card:not(:disabled)')).toBe(true);
    await openGame(page, 'Grid Duel');
    expect(await allReachable(page, '.gd-cell')).toBe(true);
    expect(await allReachable(page, '.gd-hand-player .gd-card-btn')).toBe(true);
  });

  test('Tile Tactics and Circuit Pulse: no panel covers the board', async ({ page }) => {
    for (const [title, panels, half] of [
      ['Tile Tactics', '.tt-pill, .tt-warden-strip', 145],
      ['Circuit Pulse', '.cp-island, .cp-hint-pill', 150],
    ] as const) {
      await openGame(page, title);
      const boxes = await page
        .locator(panels)
        .evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().left, el.getBoundingClientRect().right]));
      expect(boxes.length).toBeGreaterThan(2);
      for (const [left, right] of boxes) {
        expect(right <= SIDEWAYS.width / 2 - half || left >= SIDEWAYS.width / 2 + half, title).toBe(true);
      }
    }
  });
});

test.describe('upright', () => {
  test.use({ viewport: UPRIGHT });

  test('PolyHand: the first screen shows the whole hand', async ({ page }) => {
    await openGame(page, 'PolyHand');
    for (const card of await page.locator('.ph-hand .ph-card').all()) {
      await expect(card).toBeInViewport({ ratio: 0.95 });
    }
  });

  test('Vector Putt: the turned course putts in the direction of the drag', async ({ page }) => {
    await openGame(page, 'Vector Putt');
    // Hole 1 runs straight up the screen here, so a straight pull down at the right power sinks it
    const strokes = page.locator('.stage-hud-value').first();
    for (let i = 0; i < 6 && !(await page.locator('.stage-hud-sub').innerText()).includes('Hole 2'); i++) {
      await page.mouse.move(180, 400);
      await page.mouse.down();
      await page.mouse.move(180, 400 + 95, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(4500);
    }
    await expect(page.locator('.stage-hud-sub')).toContainText('Hole 2');
    expect(Number(await strokes.innerText())).toBeLessThanOrEqual(3);
  });

  test('Grid Duel: the first tap shows the result, the second places the card', async ({ page }) => {
    await openGame(page, 'Grid Duel');
    await expect(page.locator('.gd-turn-player')).toBeVisible();
    const hand = page.locator('.gd-hand-player .gd-card-btn');
    const cells = page.locator('.gd-cell-playable');
    await cells.nth(0).tap();
    await cells.nth(3).tap();
    await expect(hand).toHaveCount(5);
    await cells.nth(3).tap();
    await expect(hand).toHaveCount(4);
  });

  test('Micro Ledger: the pulse button stays in view above the shop', async ({ page }) => {
    await openGame(page, 'Micro Ledger');
    await page.locator('.ml-dashboard').evaluate((el) => (el.scrollTop = 500));
    const core = page.locator('.ml-core-btn');
    await expect(core).toBeInViewport({ ratio: 1 });
    await core.tap();
    await expect(page.locator('.ml-energy-val')).toHaveText('1');
  });
});
