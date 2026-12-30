import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay } from './helpers';

const KEY = 'polyarcade:v1:state:micro-ledger';

/** A save from before the shop existed */
async function openWithSave(page: Page, extra: Record<string, unknown>): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([key, more]) => {
      localStorage.setItem('polyarcade:v1:pref:reset:idle-balance-2', JSON.stringify({ v: 1, data: true }));
      const data = {
        version: 2,
        energy: 0,
        runEnergyEarned: 0,
        owned: { spark: 0, prism: 0, conduit: 0, reactor: 0, singularity: 0 },
        researched: [],
        artifacts: 0,
        prestiges: 0,
        peakRate: 0,
        totalClicks: 1,
        bulkMode: '1',
        savedAtMs: Date.now(),
        ...(more as object),
      };
      localStorage.setItem(key as string, JSON.stringify({ v: 1, data }));
    },
    [KEY, extra] as const
  );
  await openGame(page, 'Micro Ledger');
}

/** Some phones, and GitHub's machine, have a wider font than this one */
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

const shopBtn = (page: Page) => page.locator('.ml-shop-btn');
const buy = (page: Page, name: string) =>
  page.locator('.ml-shop').getByRole('button', { name: new RegExp(`^${name}:`) });

test('Micro Ledger: a reset pays Seals and the shop outlives resets', async ({ page }) => {
  await openWithSave(page, { runEnergyEarned: 21e6 });
  await expect(shopBtn(page)).toHaveText('Shop · 0');
  await page.locator('.ml-prestige-btn').click();
  await expect(page.locator('.arcade-modal', { hasText: 'Forge' })).toContainText('+2 Seals');
  await page.getByRole('button', { name: 'Prestige (+1)' }).last().click();
  await expect(shopBtn(page)).toHaveText('Shop · 2');

  await shopBtn(page).click();
  await buy(page, 'Auto-buyer').click();
  await expect(page.locator('.ml-shop-balance')).toHaveText('1 Seal');
  await expect(buy(page, 'Auto-buyer')).toHaveText('Needs 2 artifacts · 1 Seal');
  await expect(buy(page, 'Auto-buyer')).toBeDisabled();

  // Esc closes the shop, not the game
  await page.keyboard.press('Escape');
  await expect(page.locator('.ml-shop')).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();

  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'Reset Current Run' }).click();
  await expect(shopBtn(page)).toHaveText('Shop · 1');
  await openGame(page, 'Micro Ledger');
  await expect(shopBtn(page)).toHaveText('Shop · 1');
  await shopBtn(page).click();
  await expect(page.locator('.ml-shop-item').first()).toContainText('Level 1/2');
});

test('Micro Ledger: artifacts of an older save are worth Seals, and upgrades work at once', async ({
  page,
}) => {
  await openWithSave(page, { artifacts: 6, prestiges: 5 });
  await expect(shopBtn(page)).toHaveText('Shop · 12');
  await shopBtn(page).click();
  await buy(page, 'Head start').click();
  await buy(page, 'Savings').click();
  await buy(page, 'Memory').click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.ml-gen-owned').first()).toHaveText('10');
  await expect(page.locator('.ml-tech-count')).toHaveText('2 / 8');
  await expect(page.locator('.ml-energy-val')).toHaveText(/^5\d\d$/);
});

for (const [width, height] of [
  [360, 640],
  [740, 360],
]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test('Micro Ledger: every shop upgrade can be reached', async ({ page }) => {
      await widenText(page);
      await openWithSave(page, { artifacts: 12, runEnergyEarned: 1e13 });
      const fits = (selector: string) =>
        page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(await fits('.ml-prestige-top')).toBe(true);
      const cancel = page.locator('.ml-modal-overlay').getByRole('button', { name: 'Cancel' });
      const prestige = () => page.locator('.ml-prestige-btn').tap();
      for (const open of [prestige, () => page.keyboard.press('r')]) {
        await open();
        await expect(page.locator('.ml-modal-overlay h2')).toBeInViewport({ ratio: 1 });
        await expect(cancel).toBeInViewport({ ratio: 1 });
        await cancel.tap();
      }

      await shopBtn(page).tap();
      expect(await fits('.ml-shop-header')).toBe(true);
      const box = (await page.locator('.ml-shop').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      await buy(page, 'Auto pulse').tap();
      await expect(page.locator('.ml-shop-balance')).toHaveText('23 Seals');
      await page.getByRole('button', { name: 'Close' }).tap();
      await expect(page.locator('.ml-click-meta')).toContainText('auto 1/s');
    });
  });
}
