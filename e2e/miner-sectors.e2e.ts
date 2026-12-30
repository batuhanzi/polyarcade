import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

const KEY = 'polyarcade:v1:state:orbit-miner';

/** Runs once, so a later visit keeps what the game saved */
async function seed(page: Page, sector: number, fields: Record<string, unknown> = {}): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([key, s, extra]) => {
      // Without this the first unlock clears the idle games
      localStorage.setItem('polyarcade:v1:pref:reset:idle-balance-2', '{"v":1,"data":true}');
      localStorage.setItem(
        key as string,
        JSON.stringify({
          v: 1,
          data: {
            version: 2,
            crystals: 1234,
            sectorCrystalsEarned: 5000,
            totalCrystalsEarned: 9e6,
            sector: s,
            upgrades: { drones: 4, beamPower: 3, thrusterSpeed: 2, cargoBay: 2, cometScanner: 1 },
            peakRate: 50,
            cometsCaught: 3,
            savedAtMs: Date.now(),
            ...(extra as object),
          },
        })
      );
    },
    [KEY, sector, fields] as const
  );
}

const save = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).data, KEY);

test('a save from before the twists keeps its progress and is told once', async ({ page }) => {
  await seed(page, 5);
  await openGame(page, 'Orbit Miner');
  const toast = page.locator('.om-root .arcade-toast');
  await expect(toast).toContainText('Hard rock');
  await expect(page.locator('.om-twist')).toContainText('beams cut 60% slower');
  await page.keyboard.press('Alt+c');
  expect(await save(page)).toMatchObject({ sector: 5, twistSeen: 5, upgrades: { drones: 4 } });
  expect((await save(page)).crystals).toBeGreaterThanOrEqual(1234);

  await openGame(page, 'Orbit Miner');
  await expect(page.locator('.om-twist')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(toast).toHaveCount(0);
});

test('the news about twists waits for the away message', async ({ page }) => {
  await seed(page, 3, { savedAtMs: Date.now() - 3_600_000 });
  await openGame(page, 'Orbit Miner');
  const toast = page.locator('.om-root .arcade-toast');
  await expect(toast).toContainText('while away');
  await expect(toast).toContainText('Comet shower', { timeout: 10_000 });
});

test('the jump screen shows the next twist, and the jump brings it', async ({ page }) => {
  await seed(page, 1, { sectorCrystalsEarned: 300_000 });
  await openGame(page, 'Orbit Miner');
  await expect(page.locator('.om-twist')).toBeHidden();
  await page.locator('.om-jump-btn').click();
  await expect(page.locator('.om-modal-twist')).toContainText('Rich ore');
  await page.getByRole('button', { name: 'Jump to Sector 2' }).click();
  await expect(page.locator('.om-twist')).toContainText('drones fly half as fast');
  await expect(page.locator('.om-upg-btn').nth(2)).toContainText('68 u/s');
  expect((await save(page)).twistSeen).toBe(2);
});

/** Some machines and phones have wider fonts than the one here */
async function widenText(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        '.stage-shell, .stage-shell * { font-family: "DejaVu Sans", Verdana, sans-serif !important; }';
      document.head.append(style);
    });
  });
}

// Sectors with the longest texts, on the field or on the jump screen
for (const sector of [2, 6, 7]) {
  for (const [width, height] of [
    [360, 640],
    [740, 360],
  ]) {
    test(`sector ${sector}: the twist and the jump screen fit ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await widenText(page);
      await seed(page, sector, { sectorCrystalsEarned: 1e12, twistSeen: sector });
      await openGame(page, 'Orbit Miner');
      const twist = (await page.locator('.om-twist').boundingBox())!;
      const dock = (await page.locator('.om-upgrade-dock').boundingBox())!;
      expect(twist.x + twist.width).toBeLessThanOrEqual(width);
      expect(twist.y + twist.height).toBeLessThanOrEqual(height);
      if (width > height) expect(twist.x + twist.width).toBeLessThanOrEqual(dock.x);
      else expect(twist.y + twist.height).toBeLessThanOrEqual(dock.y);
      const jump = page.locator('.om-jump-btn');
      await expect(jump).toBeInViewport({ ratio: 1 });
      await jump.click();
      for (const name of [`Jump to Sector ${sector + 1}`, 'Cancel']) {
        await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      await expect(page.locator('.om-modal-twist')).toBeInViewport({ ratio: 1 });
    });
  }
}
