import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay } from './helpers';

test('Grid Duel: R asks before restarting the gauntlet', async ({ page }) => {
  await openGame(page, 'Grid Duel');
  const prompt = page.getByRole('heading', { name: 'Restart the Gauntlet?' });
  const occupied = page.locator('.gd-cell-occupied');

  // The opponent opens; nothing to lose before our own first card
  await expect(page.locator('.gd-turn-player')).toBeVisible();
  await page.keyboard.press('r');
  await expect(prompt).toBeHidden();
  await expect(page.locator('.gd-turn-player')).toBeVisible();

  await page.locator('.gd-cell-playable').first().click();
  await expect(occupied).toHaveCount(3);
  await expect(page.locator('.gd-turn-player')).toBeVisible();
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(prompt).toBeHidden();
  await expect(occupied).toHaveCount(3);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'Restart Gauntlet' }).click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('.gd-hand-player .gd-card-btn')).toHaveCount(5);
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

/** R must ask, a second R must not confirm, cancel keeps the run and confirm restarts it. */
const expectRestartPrompt = async (
  page: Page,
  opts: { title: string; confirm: string; progress: string; later: string; first: string }
): Promise<void> => {
  const prompt = page.getByRole('heading', { name: opts.title });
  const progress = page.locator(opts.progress);

  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toHaveCount(1);
  await expect(progress).toContainText(opts.later);
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await expect(prompt).toBeHidden();
  await expect(progress).toContainText(opts.later);

  await page.keyboard.press('r');
  await page.getByRole('button', { name: opts.confirm }).click();
  await expect(prompt).toBeHidden();
  await expect(progress).toContainText(opts.first);

  // Back at the start there is nothing to lose, so R restarts without asking
  await page.keyboard.press('r');
  await expect(prompt).toBeHidden();
};

test('Vector Putt: R asks once a hole is done', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Vector Putt');
  const tag = page.locator('.vp-hud-hole-tag');
  const first = (await tag.textContent())!;
  const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  // Weak shots: the stroke limit moves play on to hole 2 even if none goes in
  for (let i = 0; i < 12 && (await tag.textContent()) === first; i++) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 40, { steps: 3 });
    await page.mouse.up();
    await page.clock.runFor(4000);
  }
  await expect(tag).not.toHaveText(first);

  await expectRestartPrompt(page, {
    title: 'Restart the round?',
    confirm: 'Restart Round',
    progress: '.vp-hud-hole-tag',
    later: (await tag.textContent())!,
    first,
  });
});

test('Gravity Flip: R asks after chamber 1, and the timer waits', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Gravity Flip');
  const tag = page.locator('.gf-hud-tag');

  await page.keyboard.down('d');
  // Run to the first block, flip over it, run to the second, flip under it to the exit
  await page.clock.runFor(1500);
  await page.keyboard.press('Space');
  await page.clock.runFor(1500);
  await page.keyboard.press('Space');
  for (let i = 0; i < 20 && (await tag.textContent()) !== 'CH 02/12'; i++) {
    await page.clock.runFor(100);
  }
  await page.keyboard.up('d');
  await expect(tag).toHaveText('CH 02/12');

  await page.keyboard.press('r');
  const header = page.locator('.stage-header, header').first();
  const before = await header.innerText();
  await page.clock.runFor(3000);
  expect(await header.innerText()).toBe(before);
  await page.getByRole('button', { name: 'Keep Playing' }).click();
  await page.clock.runFor(500);
  expect(await header.innerText()).not.toBe(before);

  await expectRestartPrompt(page, {
    title: 'Restart the run?',
    confirm: 'Restart Run',
    progress: '.gf-hud-tag',
    later: 'CH 02/12',
    first: 'CH 01/12',
  });
});

test('Esc closes an open prompt before it pauses', async ({ page }) => {
  await openGame(page, 'Micro Ledger');
  const prompt = page.getByRole('heading', { name: 'Reset Micro Ledger?' });
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(pauseOverlay(page)).toBeVisible();
});

test('Micro Ledger: Space pulses after clicking Core, and a held Enter pulses once', async ({
  page,
}) => {
  await openGame(page, 'Micro Ledger');
  const core = page.locator('.ml-core-btn');
  const energy = async () => Number((await page.locator('.ml-energy-val').textContent())!.replace(/,/g, ''));
  await core.click();
  const afterClick = await energy();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Space');
  await expect.poll(energy).toBe(afterClick + 3);

  await core.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect.poll(energy).toBe(afterClick + 4);
});

for (const title of ['Hex Shift', 'Tile Tactics', 'Micro Ledger', 'Orbit Miner']) {
  test(`${title}: stops drawing while paused`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __frames: number };
      w.__frames = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        w.__frames++;
        return raf(cb);
      };
    });
    const frames = () => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
    await openGame(page, title);
    await page.keyboard.press('p');
    await expect(pauseOverlay(page)).toBeVisible();
    await page.waitForTimeout(300);
    const paused = await frames();
    await page.waitForTimeout(500);
    expect(await frames()).toBeLessThan(paused + 5);
    await page.keyboard.press('p');
    await expect.poll(frames).toBeGreaterThan(paused + 10);
  });
}

test('the controls card stays on screen on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openGame(page, 'Circuit Pulse');
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Show controls' }).click();
  const card = page.getByRole('dialog', { name: 'Circuit Pulse controls' });
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(700);
});
