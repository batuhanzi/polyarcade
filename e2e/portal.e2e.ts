import { expect, test, type Page } from '@playwright/test';
import { unlock } from './helpers';

const openPortal = async (page: Page): Promise<void> => {
  await page.goto('/');
  await unlock(page);
};
const card = (page: Page, title: string) =>
  page.getByRole('button', { name: `Play ${title}`, exact: true });
const star = (page: Page, title: string) =>
  page.getByRole('button', { name: `Favourite ${title}`, exact: true });
const filter = (page: Page, name: string) => page.getByRole('tab', { name });
const back = (page: Page) => page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

test('Continue shows the last four games, newest first, and makes room for search results', async ({ page }) => {
  await openPortal(page);
  const row = page.getByRole('region', { name: 'Continue playing' });
  await expect(row).toBeHidden();

  for (const title of ['Chess', 'Hex Shift', 'Reversi', 'Four Drop', 'Geo Merge', 'Hex Shift']) {
    await card(page, title).click();
    await back(page);
  }
  await expect(row.locator('strong')).toHaveText(['Hex Shift', 'Geo Merge', 'Four Drop', 'Reversi']);

  await page.getByRole('searchbox').fill('chess');
  await expect(row).toBeHidden();
  await page.getByRole('searchbox').fill('');

  await row.getByRole('button', { name: 'Continue Four Drop' }).click();
  await expect(page.locator('.stage-shell')).toContainText('Four Drop');
});

test('the page returns to the same filter, search, view and place after a game', async ({ page }) => {
  await openPortal(page);
  await filter(page, 'Puzzle').click();
  await card(page, 'Hex Shift').click();
  await back(page);
  await expect(filter(page, 'Puzzle')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.game-card')).toHaveCount(3);

  await page.getByRole('searchbox').fill('chess');
  await card(page, 'Chess').click();
  await back(page);
  await expect(page.getByRole('searchbox')).toHaveValue('chess');
  await expect(page.locator('.game-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search' }).click();

  // Locking in the game must not lose the place either
  await page.getByRole('button', { name: 'By Genre' }).click();
  await card(page, 'Node Flow').scrollIntoViewIfNeeded();
  // Read at the moment of the click, which may itself scroll a little
  await page.evaluate(() => {
    const save = () => (document.body.dataset.clickedAt = String(window.scrollY));
    window.addEventListener('click', save, { capture: true, once: true });
  });
  await card(page, 'Node Flow').click();
  const before = Number(await page.locator('body').getAttribute('data-clicked-at'));
  expect(before).toBeGreaterThan(500);
  await page.keyboard.press('Alt+c');
  await unlock(page);
  await back(page);
  expect(Math.abs((await scrollY(page)) - before)).toBeLessThan(3);
  await expect(card(page, 'Node Flow')).toBeInViewport();

  // The view is kept for the next visit, the filter is not
  await openPortal(page);
  await expect(page.getByRole('button', { name: 'By Genre' })).toHaveAttribute('aria-pressed', 'true');
  await expect(filter(page, 'All')).toHaveAttribute('aria-selected', 'true');
});

test('the first game played does not shift the list when its Continue row appears', async ({ page }) => {
  // Positions are measured, so without the opening animation
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPortal(page);
  await card(page, 'Micro Ledger').scrollIntoViewIfNeeded();
  const top = async () => (await card(page, 'Micro Ledger').boundingBox())!.y;
  const before = await top();
  await card(page, 'Micro Ledger').click();
  await back(page);
  await expect(page.getByRole('region', { name: 'Continue playing' })).toHaveCount(1);
  expect(Math.abs((await top()) - before)).toBeLessThan(3);
});

test('favourites get their own filter and are kept', async ({ page }) => {
  await openPortal(page);
  await expect(filter(page, 'Favourites')).toHaveCount(0);
  await star(page, 'Chess').click();
  // With the keyboard the star must not also start the game
  await star(page, 'Geo Merge').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.stage-shell')).toHaveCount(0);
  await expect(star(page, 'Geo Merge')).toHaveAttribute('aria-pressed', 'true');

  await openPortal(page);
  await filter(page, 'Favourites (2)').click();
  await expect(page.locator('.game-card-title')).toHaveText(['Geo Merge', 'Chess']);
  await star(page, 'Chess').click();
  await expect(page.locator('.game-card-title')).toHaveText(['Geo Merge']);
  // Removing the last one goes back to the full list
  await star(page, 'Geo Merge').click();
  await expect(page.locator('.game-card')).toHaveCount(20);
  await expect(filter(page, 'Favourites')).toHaveCount(0);
});

for (const [name, viewport] of [
  ['upright', { width: 360, height: 640 }],
  ['sideways', { width: 740, height: 360 }],
] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the list is short, fits the width and every filter can be reached', async ({ page }) => {
      await openPortal(page);
      const [screens, overflow] = await page.evaluate(() => {
        const el = document.documentElement;
        return [el.scrollHeight / window.innerHeight, el.scrollWidth - window.innerWidth];
      });
      expect(screens).toBeLessThan(5);
      expect(overflow).toBeLessThanOrEqual(0);

      await star(page, 'Ricochet Dash').tap();
      await expect(filter(page, 'Favourites')).toBeVisible();
      await filter(page, 'Idle').tap();
      await expect(filter(page, 'Idle')).toBeInViewport({ ratio: 1 });
      await card(page, 'Orbit Miner').tap();
      await back(page);
      await expect(filter(page, 'Idle')).toBeInViewport({ ratio: 1 });
    });
  });
}

test.describe('banner, news and favourites', () => {
  test.use({ reducedMotion: 'no-preference' });
  const banner = (page: Page) => page.getByRole('region', { name: 'Highlights' });
  const slide = (page: Page) => page.locator('.banner-slide.is-active .banner-title');

  test('the banner changes by itself, waits for the mouse, and stops once it is used', async ({ page }) => {
    await page.clock.install();
    await openPortal(page);
    await page.mouse.move(5, 5);
    await page.clock.runFor(1000);
    const first = (await slide(page).textContent())!;
    await page.clock.runFor(8000);
    await expect(slide(page)).not.toHaveText(first);

    const second = (await slide(page).textContent())!;
    // Moved into view, not only marked as the current one
    await expect(page.locator('.banner-slide.is-active')).toBeInViewport({ ratio: 0.99 });
    const box = (await banner(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.clock.runFor(20_000);
    await expect(slide(page)).toHaveText(second);

    await banner(page).getByRole('button', { name: 'Previous slide' }).click();
    await expect(slide(page)).toHaveText(first);
    await page.mouse.move(5, 5);
    await page.clock.runFor(20_000);
    await expect(slide(page)).toHaveText(first);
  });

  test('it stands still for people who prefer less motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await openPortal(page);
    const first = (await slide(page).textContent())!;
    await page.clock.runFor(30_000);
    await expect(slide(page)).toHaveText(first);
  });

  test('the arrows go all the way round, and only the slide in view can be pressed', async ({ page }) => {
    await openPortal(page);
    const count = await page.locator('.banner-slide').count();
    const first = (await slide(page).textContent())!;
    for (let i = 0; i < count; i++) {
      await expect(page.locator('.banner-slide:not([inert])')).toHaveCount(1);
      await banner(page).getByRole('button', { name: 'Next slide' }).click();
    }
    await expect(slide(page)).toHaveText(first);
    await expect(page.locator('.banner-slide.is-active')).toBeInViewport({ ratio: 0.99 });
    await banner(page).getByRole('button', { name: `Play now: ${first}` }).click();
    await expect(page.locator('.stage-switcher-title')).toHaveText(first);
  });

  test('a label goes away once the game is opened', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-02T12:00:00'));
    await openPortal(page);
    const chip = card(page, 'Car Park').locator('.news-chip');
    await expect(chip).toHaveText('New');
    await card(page, 'Car Park').click();
    await back(page);
    await expect(chip).toHaveCount(0);
    // An old label is gone by itself
    await page.clock.setFixedTime(new Date('2027-03-02T12:00:00'));
    await openPortal(page);
    await expect(page.locator('.game-card .news-chip')).toHaveCount(0);
  });

  test("What's New lists every change, starts games and closes with Esc", async ({ page }) => {
    await openPortal(page);
    const open = () => page.getByRole('button', { name: "What's New" }).click();
    const dialog = page.getByRole('dialog', { name: "What's New" });
    await open();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('heading', { name: '31 December 2026' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Locking hides it with the rest
    await open();
    await page.keyboard.press('Alt+c');
    await expect(dialog).toBeHidden();
    await page.keyboard.press('Escape');
    await unlock(page);
    await dialog.getByRole('button', { name: /^Car Park/ }).click();
    await expect(page.locator('.stage-switcher-title')).toHaveText('Car Park');
  });

  test('a new favourite fills its row without moving the list', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPortal(page);
    const row = page.getByRole('region', { name: 'Favourite games' });
    await expect(row).toBeHidden();
    await star(page, 'Chess').scrollIntoViewIfNeeded();
    const top = async () => (await star(page, 'Chess').boundingBox())!.y;
    const before = await top();
    await star(page, 'Chess').click();
    await expect(row).toHaveCount(1);
    expect(Math.abs((await top()) - before)).toBeLessThan(3);
    await row.getByRole('button', { name: 'Open Chess' }).click();
    await expect(page.locator('.stage-switcher-title')).toHaveText('Chess');
  });

  test('the row of new and updated games scrolls with its arrows', async ({ page }) => {
    await openPortal(page);
    const row = page.getByRole('region', { name: 'New and updated games' });
    const last = row.locator('.continue-card').last();
    await expect(last).not.toBeInViewport();
    const on = row.getByRole('button', { name: 'Scroll on' });
    for (let i = 0; i < 6 && (await on.isEnabled()); i++) {
      await on.click();
      await page.waitForTimeout(500);
    }
    await expect(last).toBeInViewport({ ratio: 0.99 });
  });
});
