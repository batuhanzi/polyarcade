import { expect, test, type Page } from '@playwright/test';
import { unlock, widenText } from './helpers';

const COVER_TITLE = 'CalcDesk — Online Calculator & Unit Tools';
const language = (page: Page, name: 'Türkçe' | 'English') => page.getByRole('button', { name, exact: true });

test('the switch turns the games page and the game header Turkish, and is kept', async ({ page }) => {
  await page.goto('/');
  await unlock(page);
  await page.getByRole('tab', { name: 'Board' }).click();
  await language(page, 'Türkçe').click();
  // The place on the page is kept
  await expect(page.getByRole('tab', { name: 'Masa (3)' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Oyna: Satranç', exact: true }).click();
  await expect(page.locator('.stage-switcher-title')).toHaveText('Satranç');
  await expect(page).toHaveTitle(COVER_TITLE);

  // The cover stays English
  await page.keyboard.press('Alt+c');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#calc-layer')).toContainText('Standard');
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Duraklatıldı' })).toBeVisible();

  await page.reload();
  await unlock(page);
  await expect(page.locator('#arcade-layer')).toHaveAttribute('lang', 'tr');
  await expect(page.getByRole('region', { name: 'Oynamaya devam et' })).toContainText('Satranç');
  await language(page, 'English').click();
  await expect(page.getByRole('button', { name: 'Play Chess', exact: true })).toBeVisible();
});

test('search finds games by both names, with or without Turkish letters', async ({ page }) => {
  await page.goto('/');
  await unlock(page);
  await language(page, 'Türkçe').click();
  for (const word of ['satranç', 'satranc', 'SATRANÇ', 'chess']) {
    await page.getByRole('searchbox').fill(word);
    await expect(page.locator('.game-card-title'), word).toHaveText(['Satranç']);
  }
});

test.describe('in a Turkish browser', () => {
  test.use({ locale: 'tr-TR' });
  test('the arcade starts in Turkish', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(COVER_TITLE);
    await unlock(page);
    await expect(page.getByRole('button', { name: 'Şansıma' })).toBeVisible();
  });
});

for (const [name, viewport] of [
  ['upright', { width: 360, height: 640 }],
  ['sideways', { width: 740, height: 360 }],
] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, locale: 'tr-TR' });

    test('everything on the Turkish games page fits', async ({ page }) => {
      await widenText(page);
      await page.goto('/');
      await unlock(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      for (const btn of await page.locator('.portal-controls button:visible').all()) {
        await expect(btn).toBeInViewport({ ratio: 1 });
      }
      await expect(language(page, 'Türkçe')).toBeHidden();
      await language(page, 'English').tap();
      await expect(page.getByRole('button', { name: 'Play Chess', exact: true })).toBeVisible();
    });
  });
}
