import { expect, test } from '@playwright/test';
import { openGame } from './helpers';

test('Tile Tactics: clicking an ally selects it; clicking again targets it', async ({ page }) => {
  await openGame(page, 'Tile Tactics');
  const box = (await page.locator('.tt-canvas-host').boundingBox())!;
  // Same geometry as getBoardMetrics(); wave 1 has Striker at (1,3) beside Aegis at (2,3)
  const tile = Math.floor(Math.min(box.width - 36, box.height - 64 - 84) / 5);
  const x0 = box.x + (box.width - tile * 5) / 2;
  const clickAegis = () => page.mouse.click(x0 + 2.5 * tile, box.y + 64 + 3.5 * tile);

  const striker = page.locator('.tt-warden-btn', { hasText: 'Striker' });
  const aegis = page.locator('.tt-warden-btn', { hasText: 'Aegis' });
  const strikerAbilityUsed = striker.locator('.tt-ap-dot.is-ability.is-used');
  await expect(striker).toHaveClass(/is-selected/);

  await clickAegis();
  await expect(aegis).toHaveClass(/is-selected/);
  await expect(strikerAbilityUsed).toHaveCount(0);

  await clickAegis();
  await expect(strikerAbilityUsed).toHaveCount(1);
});

const PHONE_GAMES = [
  'Gravity Flip',
  'Circuit Pulse',
  'Tile Tactics',
  'PolyHand',
  'Grid Duel',
  'Pyramid Pulse',
  'Node Flow',
  'Micro Ledger',
  'Orbit Miner',
];

for (const [width, height] of [
  [390, 844],
  [360, 640],
]) {
  test.describe(`phone ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    for (const title of PHONE_GAMES) {
      test(`${title}: every button can be tapped`, async ({ page }) => {
        await openGame(page, title);
        const unreachable = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('.stage-container button')) {
            if (!el.offsetParent) continue;
            el.scrollIntoView({ block: 'nearest' });
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            if (r.left < -1 || r.right > innerWidth + 1 || !hit || !el.contains(hit)) {
              bad.push((el.getAttribute('aria-label') ?? el.textContent ?? '').trim());
            }
          }
          return bad;
        });
        expect(unreachable).toEqual([]);
      });
    }

    test('Gravity Flip: holding a run button starts the run', async ({ page }) => {
      await openGame(page, 'Gravity Flip');
      const time = page.locator('.stage-hud-value').first();
      await expect(time).toHaveText('0.0s');
      await page.getByRole('button', { name: 'Move right' }).dispatchEvent('pointerdown');
      await expect(time).not.toHaveText('0.0s');
    });
  });
}
