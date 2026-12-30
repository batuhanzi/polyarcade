import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

/** GitHub's machine and many phones have a wider font than a desktop browser */
const widenText = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent =
        '.stage-shell, .stage-shell * { font-family: "DejaVu Sans", Verdana, sans-serif !important; }';
      document.head.append(style);
    });
  });

/** Bends the curved part of the XP formula so that every point of XP is a level */
const quickLevels = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    const pow = Math.pow;
    Math.pow = (x, y) => (y === 1.45 ? (-9 * x - 13) / 4 : pow(x, y));
  });

const start = async (page: Page): Promise<void> => {
  await quickLevels(page);
  await page.clock.install();
  await openGame(page, 'Orbit Swarm');
};

/** Circles until the next upgrade draft opens. */
const nextDraft = async (page: Page): Promise<void> => {
  const draft = page.locator('.os-draft-modal');
  const route = ['d', 's', 'a', 'w'];
  for (let i = 0; i < 120 && !(await draft.isVisible()); i++) {
    await page.keyboard.down(route[i % 4]);
    await page.clock.runFor(450);
    await page.keyboard.up(route[i % 4]);
  }
  await expect(draft).toBeVisible();
};

const cardNames = (page: Page): Promise<string[]> =>
  page.locator('.os-upgrade-name').allTextContents();

/** Picks upgrades, the wanted ones first, until the evolution card turns up. */
const playToEvolution = async (page: Page): Promise<void> => {
  const wanted = ['Pulse Bolt', 'XP Magnet', 'Hull Plating'];
  const evolution = page.locator('.os-upgrade-card.is-evolution');
  for (let i = 0; i < 40; i++) {
    await nextDraft(page);
    if (await evolution.count()) return;
    const names = await cardNames(page);
    const pick = wanted.map((name) => names.indexOf(name)).find((at) => at >= 0) ?? 0;
    await page.keyboard.press(String(pick + 1));
  }
  throw new Error('No evolution card in 40 drafts');
};

test('Orbit Swarm: one reroll per run deals three other cards', async ({ page }) => {
  await start(page);
  await nextDraft(page);
  const reroll = page.locator('.os-reroll-btn');
  await expect(reroll).toBeEnabled();
  const before = await cardNames(page);
  await page.keyboard.press('4');
  const after = await cardNames(page);
  expect(after).toHaveLength(3);
  expect(after.filter((name) => before.includes(name))).toEqual([]);
  await expect(reroll).toBeDisabled();
  await expect(reroll).toHaveText('Reroll used');
  await page.keyboard.press('4');
  expect(await cardNames(page)).toEqual(after);

  // Still used in the next draft
  await page.keyboard.press('1');
  await nextDraft(page);
  await expect(reroll).toBeDisabled();

  // A new run has its own
  await page.keyboard.press('r');
  await page.getByRole('button', { name: 'Start Over', exact: true }).click();
  await expect(page.locator('.os-draft-modal')).toBeHidden();
  await nextDraft(page);
  await expect(reroll).toBeEnabled();
  await reroll.click();
  await expect(reroll).toBeDisabled();
});

test('Orbit Swarm: a maxed weapon with its passive evolves', async ({ page }) => {
  await start(page);
  await nextDraft(page);
  await expect(page.locator('.os-upgrade-hint').first()).toContainText('evolve', { ignoreCase: true });
  await playToEvolution(page);

  const card = page.locator('.os-upgrade-card').first();
  await expect(card).toHaveClass(/is-evolution/);
  await expect(card).toContainText('Seeker Swarm');
  await expect(card).toContainText('EVOLVE');
  // A reroll never takes the evolution away
  await page.locator('.os-reroll-btn').click();
  await expect(card).toContainText('Seeker Swarm');

  await page.keyboard.press('1');
  const badge = page.locator('.os-badge.is-evolved');
  await expect(badge).toHaveCount(1);
  await expect(badge).toContainText('Seeker');
  await expect(badge).toContainText('EVO');
});

for (const [name, viewport] of [
  ['upright', { width: 360, height: 640 }],
  ['sideways', { width: 740, height: 360 }],
] as const) {
  test.describe(`${name} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('Orbit Swarm: the whole draft with an evolution can be reached', async ({ page }) => {
      await widenText(page);
      await start(page);
      await playToEvolution(page);
      const parts = page.locator('.os-upgrade-card, .os-reroll-btn');
      await expect(parts).toHaveCount(4);
      const stage = (await page.locator('.stage-container').boundingBox())!;
      for (const part of await parts.all()) {
        const box = (await part.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(stage.y);
        expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
        // Nothing is cut off inside a card
        expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      await expect(page.locator('.os-draft-modal .arcade-kbd:visible')).toHaveCount(0);
      await page.locator('.os-reroll-btn').tap();
      await page.locator('.os-upgrade-card.is-evolution').tap();
      await expect(page.locator('.os-badge.is-evolved')).toBeVisible();
    });
  });
}
