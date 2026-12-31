import { expect, test, type Page } from '@playwright/test';
import { LEVELS } from '../src/games/car-park/levels';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

const STATE = 'polyarcade:v1:state:car-park';
const list = (page: Page) => page.locator('.cpk-list');
const result = (page: Page) => page.locator('.cpk-result');
const time = (page: Page) => page.locator('.cpk-time');

/** As if every level before `last` were finished with 2 stars, and `last` was played last */
async function openAt(page: Page, last: number): Promise<void> {
  const bests = LEVELS.map((_, i) => (i < last ? { stars: 2, time: 20 } : null));
  await page.addInitScript(
    ([key, data]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, data);
    },
    [STATE, JSON.stringify({ v: 1, data: { bests, last } })] as const
  );
  await openGame(page, 'Car Park');
}

const hold = async (page: Page, key: string, ms: number): Promise<void> => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};

test('level 1 with the keyboard: park, get stars, and level 2 opens', async ({ page }) => {
  await openGame(page, 'Car Park');
  await expect(list(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Level 2, Turn In, locked' })).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeHidden();

  // The space is straight ahead: drive most of the way, then on in small steps
  await hold(page, 'ArrowUp', 2850);
  for (let i = 0; i < 25; i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(350);
    if (await page.getByText('Hold still…').isVisible()) break;
    await page.keyboard.up('Space');
    await hold(page, 'ArrowUp', 260);
  }
  await expect(result(page)).toContainText('Parked!');
  await page.keyboard.up('Space');
  await expect(result(page).getByRole('img', { name: '3 of 3 stars' })).toBeVisible();
  await expect(page.locator('.stage-header')).toContainText('3/180');

  await page.keyboard.press('Enter'); // the next level
  await expect(result(page)).toBeHidden();
  await expect(page.locator('.cpk-name')).toHaveText('Turn In');
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: /^Level 1, First Space, 3 of 3 stars/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Level 2, Turn In, not finished yet' })).toBeFocused();

  // Saved, and shown on the games page
  await page.reload();
  await unlock(page);
  await expect(page.locator('.game-card', { hasText: 'Car Park' })).toContainText('3/180');
});

test('hard: the first hit ends the try, and R starts it again at once', async ({ page }) => {
  await openAt(page, 40);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cpk-hit.is-left')).toHaveCount(1);
  await page.keyboard.down('d');
  await hold(page, 'w', 2500);
  await page.keyboard.up('d');
  await expect(result(page)).toContainText('Crashed');
  await page.keyboard.press('r');
  await expect(result(page)).toBeHidden();
  await expect(time(page)).toHaveText('0.0s');
  await expect(page.locator('.cpk-hit.is-left')).toHaveCount(1);
});

test('locking while driving pauses, and the car does not drive on afterwards', async ({ page }) => {
  await openGame(page, 'Car Park');
  await page.keyboard.press('Enter');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(500);
  await page.keyboard.press('Alt+c');
  await expect(page.locator('#calc-layer')).toBeVisible();
  await page.keyboard.up('ArrowUp'); // the game does not hear this
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  const before = await time(page).textContent();
  await page.waitForTimeout(400);
  expect(await time(page).textContent()).toBe(before);
  await pauseOverlay(page).getByRole('button', { name: 'Resume' }).click();
  // Level 1 has a wall ahead: with the gas still on, the car would be in the space or have hit something
  await page.waitForTimeout(3500);
  await expect(page.locator('.cpk-hit.is-left')).toHaveCount(3);
  await expect(page.getByText('Hold still…')).toBeHidden();
  await expect(result(page)).toBeHidden();
});

test('the level list works with the arrow keys', async ({ page }) => {
  await openAt(page, 7);
  await expect(page.getByRole('button', { name: /^Level 8,/ })).toBeFocused();
  await page.keyboard.press('ArrowRight'); // level 9 is locked
  await expect(page.getByRole('button', { name: /^Level 8,/ })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('button', { name: /^Level 3,/ })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('button', { name: /^Easy/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /^Medium/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^Level 21,/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cpk-name')).toHaveText('Kerbside');
  await page.keyboard.press('l');
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();
});

for (const [name, viewport] of [
  ['upright', { width: 360, height: 640 }],
  ['sideways', { width: 740, height: 360 }],
] as const) {
  test.describe(`${name} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the buttons drive the car and nothing is off the screen', async ({ page }) => {
      await widenText(page);
      await openGame(page, 'Car Park');
      await page.getByRole('button', { name: /^Level 1,/ }).tap();
      for (const btn of ['Steer left', 'Steer right', 'Backward', 'Forward', 'Levels']) {
        await expect(page.getByRole('button', { name: btn, exact: true })).toBeInViewport({ ratio: 1 });
      }
      await expect(page.locator('.cpk-pill')).toBeInViewport({ ratio: 1 });
      await expect(time(page)).toHaveText('0.0s');
      const gas = page.getByRole('button', { name: 'Forward' });
      await gas.dispatchEvent('pointerdown');
      await expect(time(page)).not.toHaveText('0.0s');
      await gas.dispatchEvent('pointerup');
    });
  });
}
