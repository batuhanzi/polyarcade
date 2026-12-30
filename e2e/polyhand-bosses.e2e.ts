import { expect, test, type Page } from '@playwright/test';
import { openGame, unlock } from './helpers';

const KEY = 'polyarcade:v1:state:polyhand';

/** A run as it was saved before bosses existed, plus whatever a test changes */
function save(over: Record<string, unknown>): Record<string, unknown> {
  const ids = ['circle', 'triangle', 'square', 'diamond'].flatMap((s) =>
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => `${s}-${v}`)
  );
  return {
    v: 1,
    phase: 'play',
    round: 3,
    endless: false,
    roundScore: 0,
    totalRunScore: 900,
    handsLeft: 4,
    discardsLeft: 3,
    credits: 10,
    handsPlayed: 5,
    sortMode: 'value',
    handIds: ids.slice(0, 8),
    drawPileIds: ids.slice(8, 31),
    discardPileIds: ids.slice(31),
    modifierIds: [],
    shopOfferIds: ['tri-prism', 'circle-halo', 'square-frame'],
    shopSoldIds: [],
    rerollCost: 2,
    lastRewardSummary: '',
    ...over,
  };
}

async function openWith(page: Page, over: Record<string, unknown>): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([key, data]) => {
      localStorage.setItem(key as string, JSON.stringify({ v: 1, data }));
      localStorage.setItem(
        'polyarcade:v1:pref:rulesSeen',
        JSON.stringify({ v: 1, data: ['polyhand'] })
      );
    },
    [KEY, save(over)] as const
  );
  await unlock(page);
  await page.getByRole('button', { name: 'Play PolyHand', exact: true }).click();
  await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });
}

/** GitHub's machine and many phones have a wider font than this one */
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

const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).data, KEY);
const card = (page: Page, name: string) => page.locator('.ph-hand').getByLabel(name);
const total = (page: Page) => page.locator('.ph-box-total .ph-counter-val');

test('the deck card shows where the cards are and covers the table', async ({ page }) => {
  await openWith(page, {});
  const deck = page.getByRole('dialog', { name: 'Your deck' });
  await page.getByRole('button', { name: 'Deck 23/36' }).click();
  await expect(deck.getByLabel(/: In deck$/)).toHaveCount(23);
  await expect(deck.getByLabel(/: In hand$/)).toHaveCount(8);
  await expect(deck.getByLabel(/: Used$/)).toHaveCount(5);
  await page.keyboard.press('1');
  await page.keyboard.press('d');
  await page.keyboard.press('Escape');
  await expect(deck).toBeHidden();
  await expect(page.locator('.stage-pause-overlay')).toBeHidden();
  await expect(page.locator('.ph-toolbar')).toContainText('0 / 5 selected');

  await page.keyboard.press('v');
  await deck.getByRole('button', { name: 'Close' }).click();
  await expect(deck).toBeHidden();
  await page.keyboard.press('1');
  await expect(page.locator('.ph-toolbar')).toContainText('1 / 5 selected');
});

test('the shop names the boss, and its rule holds in the round', async ({ page }) => {
  await openWith(page, { phase: 'shop', bossId: 'no-discards' });
  await expect(page.locator('.ph-shop .ph-boss')).toContainText('Next round: boss');
  await expect(page.locator('.ph-shop .ph-boss')).toContainText('No discards, but one more hand.');
  await page.getByRole('button', { name: /^Start Round 4/ }).click();
  await expect(page.locator('.arcade-toast')).toHaveText('Boss round: No way back');
  await expect(page.locator('.ph-top .ph-boss')).toContainText('No discards, but one more hand.');
  await expect(page.locator('.ph-stats-row')).toContainText('Hands 5');
  await expect(page.locator('.ph-stats-row')).toContainText('Discards 0');
});

test('the preview and the score follow the boss, and a reload keeps it', async ({ page }) => {
  await openWith(page, { round: 4, bossId: 'slow-start' });
  // High card 8: (10 + 8) x 1, halved for the first hand
  await card(page, 'Amber Circle 8').click();
  await expect(total(page)).toHaveText('9');
  await expect(page.locator('.ph-top .ph-boss')).toHaveClass(/ph-is-hit/);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page)).roundScore).toBe(9);

  await openGame(page, 'PolyHand');
  await expect(page.locator('.ph-top .ph-boss')).toContainText('Slow start');
  // High card 7, in full: the first hand is still remembered
  await card(page, 'Emerald Circle 7').click();
  await expect(total(page)).toHaveText('17');
});

test('an older save gets a boss that stays, but not in a round under way', async ({ page }) => {
  await openWith(page, { phase: 'shop' });
  const rule = await page.locator('.ph-shop .ph-boss').innerText();
  const { bossId } = await stored(page);
  expect(bossId).toBeTruthy();
  await openGame(page, 'PolyHand');
  expect(await page.locator('.ph-shop .ph-boss').innerText()).toBe(rule);

  await openWith(page, { round: 4, roundScore: 940 });
  await expect(page.locator('.ph-boss')).toHaveCount(0);
  await card(page, 'Amber Circle 8').click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ph-shop .ph-boss')).toContainText('Boss in round 8');
});

for (const viewport of [
  { width: 360, height: 640 },
  { width: 740, height: 360 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('a boss round and the deck card fit', async ({ page }) => {
      await widenText(page);
      await openWith(page, { round: 4, bossId: 'no-repeats', modifierIds: ['tri-prism'] });
      for (const el of await page.locator('.ph-hand .ph-card').all()) {
        await expect(el).toBeInViewport({ ratio: 0.95 });
      }
      await page.getByRole('button', { name: 'Deck 23/36' }).tap();
      await expect(page.locator('.ph-deck-modal')).toBeInViewport({ ratio: 0.99 });
      await page.getByRole('button', { name: 'Close' }).tap();
      await expect(page.locator('.ph-deck-modal')).toBeHidden();
    });
  });
}
