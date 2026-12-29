import { expect, test, type Page } from '@playwright/test';
import { toSave } from '../src/games/tile-tactics/save';
import { createWaveState, offerPerks, type TacticsState } from '../src/games/tile-tactics/tactics';
import { openGame, unlock } from './helpers';

/** Boards are random, so a test that needs to know one starts from a save */
const saveTactics = async (page: Page, state: TacticsState): Promise<void> => {
  await page.goto('/');
  await page.evaluate(
    (data) => localStorage.setItem('polyarcade:v1:state:tile-tactics', JSON.stringify({ v: 1, data })),
    toSave(state)
  );
};

test('Tile Tactics: clicking an ally selects it; clicking again targets it', async ({ page }) => {
  const start = createWaveState(1);
  start.grid = start.grid.map((row) => row.map((tile) => (tile === 'core' ? tile : 'floor')));
  start.units = start.units.filter((u) => u.team === 'enemy').slice(0, 1).concat(
    start.units.filter((u) => u.team === 'warden')
  );
  Object.assign(start.units[0], { x: 4, y: 0 });
  const spots = { striker: 1, aegis: 2, shifter: 4 };
  for (const u of start.units) if (u.role) Object.assign(u, { x: spots[u.role], y: 3 });
  await saveTactics(page, start);
  await openGame(page, 'Tile Tactics');
  const box = (await page.locator('.tt-canvas-host').boundingBox())!;
  // Same geometry as getBoardMetrics(); the save has Striker at (1,3) beside Aegis at (2,3)
  const tile = Math.floor(Math.min(box.width - 36, box.height - 64 - 102) / 5);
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

test('Tile Tactics: an upgrade is picked after a wave and the run survives leaving', async ({ page }) => {
  const cleared = createWaveState(3, 2, 3);
  cleared.units = cleared.units.filter((u) => u.team === 'warden');
  cleared.phase = 'wave-clear';
  offerPerks(cleared);
  await saveTactics(page, cleared);
  await openGame(page, 'Tile Tactics');

  await expect(page.locator('.tt-perk')).toHaveCount(3);
  // Space is what ends a turn, so it must not pick an upgrade by accident
  await page.keyboard.press('Space');
  await expect(page.locator('.tt-perk')).toHaveCount(3);
  await page.keyboard.press('2');
  await expect(page.locator('.tt-perk')).toHaveCount(0);
  await expect(page.locator('.stage-hud-sub')).toContainText('Wave 4');

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: 'Play Tile Tactics', exact: true }).click();
  await expect(page.locator('.stage-hud-sub')).toContainText('Wave 4');
  await expect(page.locator('.stage-hud-value').first()).toHaveText('3');
});

test('the rules show once, before the first game', async ({ page }) => {
  await page.goto('/');
  await unlock(page);
  const play = page.getByRole('button', { name: 'Play Grid Duel', exact: true });
  const rules = page.getByRole('heading', { name: 'How to play Grid Duel' });
  await play.click();
  await expect(rules).toBeVisible();
  // The opponent opens match 1, but waits until the rules are closed
  await page.waitForTimeout(2000);
  await expect(page.locator('.gd-cell-occupied')).toHaveCount(0);
  await page.keyboard.press('r');
  await expect(rules).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);
  await expect(page.locator('.stage-pause-overlay')).toBeHidden();
  await expect(page.locator('.gd-cell-occupied')).toHaveCount(1);

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await play.click();
  await expect(page.locator('.gd-cell-occupied')).toHaveCount(1);
  await expect(rules).toHaveCount(0);
});

test('locking with the rules open keeps the game paused', async ({ page }) => {
  await page.goto('/');
  await unlock(page);
  await page.getByRole('button', { name: 'Play Grid Duel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'How to play Grid Duel' })).toBeVisible();
  await page.keyboard.press('Alt+c');
  await unlock(page);
  await expect(page.locator('.stage-pause-overlay')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.gd-cell-occupied')).toHaveCount(0);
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
