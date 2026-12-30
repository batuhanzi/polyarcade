import { expect, test } from '@playwright/test';
import { openGame, unlock } from './helpers';

const stored = (key: string): string => `polyarcade:v1:${key}`;

test('old idle progress and bests are cleared once; other games keep theirs', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const set = (key: string, data: unknown): void =>
      localStorage.setItem(`polyarcade:v1:${key}`, JSON.stringify({ v: 1, data }));
    for (const id of ['node-flow', 'micro-ledger', 'orbit-miner']) set(`best:${id}`, 1e18);
    set('state:orbit-miner', { version: 1, crystals: 1e15, sector: 30, upgrades: { drones: 80 } });
    set('best:hex-shift', 4321);
  });
  await unlock(page);
  await expect(page.locator('#arcade-layer')).toContainText('4,321');
  await expect(page.locator('#arcade-layer')).not.toContainText('Qi');
  await page.getByRole('button', { name: 'Play Orbit Miner', exact: true }).click();
  // The first visit starts with the rules, and the game waits for them
  await page.getByRole('button', { name: 'Got It' }).click();
  await expect(page.locator('.om-sector-pill')).toContainText(/sector 1\b/i);

  // The new save must survive the next visit
  await page.locator('.om-upg-btn').first().click({ timeout: 20_000 });
  await page.keyboard.press('Alt+c');
  const saved = await page.evaluate((k) => localStorage.getItem(k), stored('state:orbit-miner'));
  expect(saved).toContain('"drones":2');
  await openGame(page, 'Orbit Miner');
  await expect(page.locator('.om-upg-btn').first()).toContainText('2');
});

test('bests that can no longer be compared are cleared once', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    for (const id of ['ricochet-dash', 'orbit-swarm', 'geo-merge', 'prism-breaker']) {
      localStorage.setItem(`polyarcade:v1:best:${id}`, JSON.stringify({ v: 1, data: 7777 }));
    }
  });
  await unlock(page);
  await expect(page.locator('#arcade-layer')).toContainText('7,777');
  const best = (id: string) =>
    page.evaluate((k) => localStorage.getItem(k), stored(`best:${id}`));
  expect(await best('ricochet-dash')).toBeNull();
  expect(await best('orbit-swarm')).toBeNull();
  expect(await best('geo-merge')).toBeNull();
  expect(await best('prism-breaker')).toContain('7777');
});

test('Node Flow: an Amplifier placed on a wire joins it', async ({ page }) => {
  await openGame(page, 'Node Flow');
  const flow = page.locator('.stage-hud-pill').first();
  await expect(flow).toContainText('1/s');

  // The starter wire crosses the board's middle; the Erase tool's cursor changes over it
  await page.keyboard.press('6');
  const canvas = page.locator('.nf-canvas-wrap canvas');
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2 + 20;
  const onWire: number[] = [];
  for (let y = box.y + 120; y < box.y + box.height - 100; y += 4) {
    await page.mouse.move(x, y);
    if ((await canvas.evaluate((el) => el.style.cursor)) === 'pointer') onWire.push(y);
  }
  expect(onWire.length).toBeGreaterThan(0);

  await page.keyboard.press('3');
  await page.mouse.click(x, onWire[Math.floor(onWire.length / 2)]);
  await expect(flow).toContainText('2/s');
  await expect(flow).toContainText('3 nodes · 2 wires');
});
