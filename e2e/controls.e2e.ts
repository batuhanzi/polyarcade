import { expect, test } from '@playwright/test';
import { openGame, pauseOverlay } from './helpers';

test('Grid Duel: R asks before restarting the gauntlet', async ({ page }) => {
  await openGame(page, 'Grid Duel');
  const prompt = page.getByRole('heading', { name: 'Restart the Gauntlet?' });
  const occupied = page.locator('.gd-cell-occupied');

  await page.keyboard.press('r');
  await expect(prompt).toBeHidden();

  await page.locator('.gd-cell-playable').first().click();
  await expect(occupied).toHaveCount(2);
  await expect(page.locator('.gd-turn-player')).toBeVisible();
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(prompt).toBeHidden();
  await expect(occupied).toHaveCount(2);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'Restart Gauntlet' }).click();
  await expect(prompt).toBeHidden();
  await expect(occupied).toHaveCount(0);
});

test('calculator keys can be pressed with the keyboard', async ({ page }) => {
  await page.goto('/');
  const display = page.locator('#calc-layer [aria-live="polite"]').first();
  const seven = page.getByRole('button', { name: '7', exact: true });
  await seven.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(display).toContainText('77');

  // Typing takes over from the focused button: Enter evaluates instead of pressing 7 again
  await page.keyboard.type('+3');
  await page.keyboard.press('Enter');
  await expect(display).toContainText('80');
});

test('toolbar and pause buttons can be pressed with the keyboard', async ({ page }) => {
  await openGame(page, 'Hex Shift');
  await page.getByRole('button', { name: 'Show controls' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Show controls' })).toHaveAttribute(
    'aria-expanded',
    'true'
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await expect(pauseOverlay(page)).toBeVisible();
  await pauseOverlay(page).getByRole('button', { name: 'Resume' }).focus();
  await page.keyboard.press('Space');
  await expect(pauseOverlay(page)).toBeHidden();
});

test('Prism Breaker: dragging sets the launch angle and releasing launches', async ({ page }) => {
  // The dashed launch arrow shows the angle, and is only drawn while a ball waits on the paddle
  await page.addInitScript(() => {
    const w = window as unknown as { __arrow: { dx: number; at: number } | null };
    w.__arrow = null;
    const proto = CanvasRenderingContext2D.prototype;
    const { setLineDash, moveTo, lineTo } = proto;
    let dashed = false;
    let start: number | null = null;
    proto.setLineDash = function (segments) {
      dashed = Array.from(segments).join() === '5,5';
      setLineDash.call(this, segments);
    };
    proto.moveTo = function (x, y) {
      start = dashed ? x : null;
      moveTo.call(this, x, y);
    };
    proto.lineTo = function (x, y) {
      if (dashed && start !== null) w.__arrow = { dx: x - start, at: performance.now() };
      dashed = false;
      lineTo.call(this, x, y);
    };
  });
  await openGame(page, 'Prism Breaker');
  const arrow = () =>
    page.evaluate(() => {
      const a = (window as unknown as { __arrow: { dx: number; at: number } | null }).__arrow;
      return { dx: a?.dx ?? 0, age: a ? performance.now() - a.at : Infinity };
    });
  const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.6;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y, { steps: 4 });
  await expect.poll(async () => (await arrow()).dx).toBeLessThan(-25);
  await page.mouse.move(x + 90, y, { steps: 4 });
  await expect.poll(async () => (await arrow()).dx).toBeGreaterThan(25);
  expect((await arrow()).age).toBeLessThan(500);

  await page.mouse.up();
  await expect.poll(async () => (await arrow()).age).toBeGreaterThan(500);
});

test('Orbit Swarm: a held key keeps steering after an upgrade pick', async ({ page }) => {
  // The first large translate of each frame is the camera, which follows the ship
  await page.addInitScript(() => {
    const w = window as unknown as { __camera: [number, number] };
    let seen = false;
    const raf = window.requestAnimationFrame.bind(window);
    const reset = (): void => {
      seen = false;
      raf(reset);
    };
    raf(reset);
    const { translate } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.translate = function (x, y) {
      if (!seen && Math.abs(x) > 60) {
        seen = true;
        w.__camera = [x, y];
      }
      translate.call(this, x, y);
    };
  });
  // A fake clock plays the minute or so before the first level-up in a few seconds
  await page.clock.install();
  await openGame(page, 'Orbit Swarm');
  const draft = page.locator('.os-draft-modal');
  const camera = () => page.evaluate(() => (window as unknown as { __camera: [number, number] }).__camera);

  const route = ['d', 's', 'a', 'w'];
  for (let i = 0; i < 160; i++) {
    const key = route[i % 4];
    await page.keyboard.down(key);
    await page.clock.runFor(600);
    if (await draft.isVisible()) break; // The key stays held through the upgrade pick
    await page.keyboard.up(key);
  }
  await expect(draft).toBeVisible();

  for (let i = 0; i < 5 && (await draft.isVisible()); i++) await page.keyboard.press('1');
  await expect(draft).toBeHidden();
  // Skip the leftover momentum: without the held key the ship has stopped by now
  await page.clock.runFor(500);
  const [x, y] = await camera();
  await page.clock.runFor(400);
  const [x2, y2] = await camera();
  expect(Math.hypot(x2 - x, y2 - y)).toBeGreaterThan(40);
});
