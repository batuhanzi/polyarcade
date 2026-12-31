import type { Page } from '@playwright/test';

export async function unlock(page: Page): Promise<void> {
  await page.keyboard.type('1337');
  await page.keyboard.press('Enter');
  await page.locator('#arcade-layer:not(.is-stealth-locked)').waitFor();
}

export async function openGame(page: Page, title: string): Promise<void> {
  await page.goto('/');
  // As if every rules card had been read; phone.e2e.ts checks the first visit
  await page.evaluate(() =>
    localStorage.setItem(
      'polyarcade:v1:pref:rulesSeen',
      JSON.stringify({ v: 1, data: ['tile-tactics', 'grid-duel', 'geo-merge', 'node-flow', 'orbit-miner', 'polyhand'] })
    )
  );
  await unlock(page);
  await page.getByRole('button', { name: `Play ${title}`, exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
}

export const pauseOverlay = (page: Page) => page.locator('.stage-pause-overlay');

/** Phones use their own fonts, some wider than the ones on this machine. Call before opening the page. */
export const widenText = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        '.portal-shell, .portal-shell *, .stage-shell, .stage-shell * { font-family: "DejaVu Sans", Verdana, sans-serif !important; }';
      document.head.append(style);
    });
  });
