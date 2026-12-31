import { expect, test } from '@playwright/test';
import { GAMES } from '../src/core/registry';
import { GAMES_TR } from '../src/core/registry-tr';
import { unlock, widenText } from './helpers';

/** Common in English texts and not words in Turkish */
const ENGLISH =
  /(?<!\p{L})(the|your?|with|this|not|left|right|level|score|play|new|wave|round|hands?|moves?|turns?|best|time|start|next|reset|close|buy|cost|speed|click|tap|press|space|drag|hold|undo|chips|cards?|shop|clear|hole|strokes?|chamber|flags?|nodes|wires?|claim|select|lv)(?!\p{L})/iu;

test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, locale: 'tr-TR' });

for (const { id, title } of GAMES) {
  test(`${title} is in Turkish and fits on a phone`, async ({ page }) => {
    await widenText(page);
    // Texts drawn on the canvas are not in the page
    await page.addInitScript(() => {
      const drawn = new Set<string>();
      Object.assign(window, { __drawn: drawn });
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        drawn.add(args[0]);
        fillText.apply(this, args);
      };
    });
    await page.goto('/');
    await unlock(page);
    const name = GAMES_TR[id].title ?? title;
    await page.getByRole('button', { name: `Oyna: ${name}`, exact: true }).click();
    await page.locator('.stage-loading-overlay').waitFor({ state: 'hidden' });

    const findEnglish = async (): Promise<string[]> => {
      const texts = await page.evaluate(() => {
        const stage = document.querySelector<HTMLElement>('.stage-shell')!;
        const labels = [...stage.querySelectorAll('[aria-label], [title]')].flatMap((el) => [
          el.getAttribute('aria-label') ?? '',
          el.getAttribute('title') ?? '',
        ]);
        const drawn = (window as unknown as { __drawn: Set<string> }).__drawn;
        return [...stage.innerText.split('\n'), ...labels, ...drawn];
      });
      return texts.filter((text) => ENGLISH.test(text));
    };
    expect(await findEnglish()).toEqual([]);

    const rules = page.getByRole('button', { name: 'Anladım' });
    if (await rules.isVisible()) await rules.tap();
    const start = page.getByRole('button', { name: /^(Oyunu Başlat|Klasik)/ });
    if (await start.isVisible()) await start.tap();
    await page.waitForTimeout(300);
    expect(await findEnglish()).toEqual([]);

    for (const btn of await page.locator('.stage-shell button:visible').all()) {
      const box = await btn.boundingBox();
      if (!box) continue;
      const label = await btn.innerText();
      expect(box.x, label).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, label).toBeLessThanOrEqual(360);
    }
  });
}
