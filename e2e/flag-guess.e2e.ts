import { expect, test, type Page } from '@playwright/test';
import { openGame, pauseOverlay, unlock, widenText } from './helpers';

const TITLE = 'Flag Guess';
interface Round {
  index: number;
  question: { answer: string; choices: string[] };
}
interface Saved {
  best: { classic: number; reverse: number };
  run: (Round & { score: number; lives: number }) | null;
  practice: Round | null;
  missed: { code: string; mode: string; right: number }[];
}
const saved = (page: Page): Promise<Saved> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('polyarcade:v1:state:flag-guess')!).data);
const status = (page: Page) => page.locator('.fg-status');
const next = (page: Page) => page.locator('[data-act="next"]');

async function start(page: Page, mode: 'Classic' | 'Reverse'): Promise<void> {
  await openGame(page, TITLE);
  await page.getByRole('button', { name: new RegExp(mode) }).click();
}

/** Picks the right or a wrong choice for the question on screen. */
async function choose(page: Page, right: boolean): Promise<void> {
  const { run, practice } = await saved(page);
  const { answer, choices } = (run ?? practice)!.question;
  const code = right ? answer : choices.find((c) => c !== answer)!;
  await page.locator(`.fg-choice[data-code="${code}"]`).click();
}

for (const mode of ['Classic', 'Reverse'] as const) {
  test(`Flag Guess ${mode}: right answers move on, three mistakes end the run`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await start(page, mode);
    await expect(page.locator('.fg-choice')).toHaveCount(4);

    for (let i = 1; i <= 3; i++) {
      await choose(page, true);
      await expect(status(page)).toContainText('Yes');
      await expect.poll(async () => (await saved(page)).run!.index).toBe(i);
    }
    for (let i = 1; i <= 3; i++) {
      await choose(page, false);
      await expect(page.locator('.fg-choice.is-right')).toHaveCount(1);
      await expect(page.locator('.fg-choice.is-wrong')).toHaveCount(1);
      // Every name is now shown with its flag
      await expect(page.locator('.fg-choice .fg-flag')).toHaveCount(4);
      await expect(page.locator('.fg-choice .fg-label')).toHaveCount(4);
      await expect(page.locator('.fg-lives svg.is-lost')).toHaveCount(i);
      await next(page).click();
    }
    await expect(page.getByRole('heading', { name: 'Out of lives' })).toBeVisible();
    await expect(page.locator('.fg-overlay')).toContainText('You knew 3 flags');
    await expect(page.locator('.arcade-badge-best')).toBeVisible();
    expect((await saved(page)).best[mode === 'Classic' ? 'classic' : 'reverse']).toBe(3);

    await page.getByRole('button', { name: 'Change Mode' }).click();
    await expect(page.getByRole('button', { name: new RegExp(mode) })).toContainText('Best: 3 flags');
    await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
    await expect(page.locator('.game-card', { hasText: TITLE })).toContainText('3 flags');
    expect(errors).toEqual([]);
  });
}

test('Flag Guess: the page never names the flag before it is answered', async ({ page }) => {
  await start(page, 'Classic');
  await expect(page.locator('.fg-ask img')).toHaveAttribute('alt', 'Flag to name');
  await page.locator('[data-act="new"]').click();
  await page.getByRole('button', { name: /Reverse/ }).click();
  const alts = await page.locator('.fg-choice img').evaluateAll((els) => els.map((e) => e.getAttribute('alt')));
  expect(alts).toEqual(['Flag 1', 'Flag 2', 'Flag 3', 'Flag 4']);
});

test('Flag Guess: can be played with number keys and Enter', async ({ page }) => {
  await start(page, 'Classic');
  const { answer, choices } = (await saved(page)).run!.question;
  const wrong = choices.findIndex((c) => c !== answer) + 1;
  await page.keyboard.press(String(wrong));
  await page.keyboard.press(String(wrong)); // a second press must not cost another life
  await expect(next(page)).toBeVisible();
  expect((await saved(page)).run!.lives).toBe(2);
  await page.keyboard.press('Enter');
  await expect(next(page)).toBeHidden();
  expect((await saved(page)).run!.index).toBe(1);
});

test('Flag Guess: leaving keeps the run and the same question', async ({ page }) => {
  await start(page, 'Reverse');
  await choose(page, true);
  await expect.poll(async () => (await saved(page)).run!.index).toBe(1);
  const before = await saved(page);
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: `Play ${TITLE}`, exact: true }).click();
  await expect(page.locator('.fg-choice')).toHaveCount(4);
  expect(await saved(page)).toEqual(before);
});

test('Flag Guess: locking right after an answer waits, then moves on', async ({ page }) => {
  await start(page, 'Classic');
  await choose(page, true);
  await page.keyboard.press('Alt+c');
  await expect(page.locator('#calc-layer')).toBeVisible();
  await page.waitForTimeout(1300);
  expect((await saved(page)).run!.index).toBe(0);
  await unlock(page);
  await expect(pauseOverlay(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved(page)).run!.index).toBe(1);
});

test('Flag Guess: R asks first, a second R is not a yes, and the score is kept', async ({ page }) => {
  await start(page, 'Classic');
  await choose(page, true);
  await expect.poll(async () => (await saved(page)).run!.index).toBe(1);
  const prompt = page.getByRole('heading', { name: 'Start a new game?' });
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('1'); // nothing may be answered behind the prompt
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(pauseOverlay(page)).toBeHidden();
  expect((await saved(page)).run).toMatchObject({ index: 1, score: 1, lives: 3 });

  await page.keyboard.press('r');
  await page.locator('.fg-root .arcade-modal').getByRole('button', { name: 'New Game' }).click();
  await expect(page.getByRole('button', { name: /Classic/ })).toContainText('Best: 1 flag');
});

test('Flag Guess: the header shows the best of the mode being played', async ({ page }) => {
  await page.addInitScript(() => {
    const put = (key: string, data: unknown) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    };
    put('polyarcade:v1:best:flag-guess', 40);
    put('polyarcade:v1:state:flag-guess', { v: 1, best: { classic: 40, reverse: 0 }, run: null });
  });
  const best = page.locator('.stage-best-pill .stage-hud-value');
  await openGame(page, TITLE);
  await expect(best).toHaveText('40');
  await page.getByRole('button', { name: /Reverse/ }).click();
  await expect(best).toHaveText('—');
  await choose(page, true);
  await expect.poll(async () => (await saved(page)).run!.index).toBe(1);
  for (let i = 0; i < 3; i++) {
    await choose(page, false);
    await next(page).click();
  }
  // A best for Reverse, though the stored best of the game stays 40
  await expect(page.locator('.arcade-badge-best')).toBeVisible();
  await expect(best).toHaveText('1');
  await page.getByRole('button', { name: 'Change Mode' }).click();
  await expect(best).toHaveText('40');
  await page.getByRole('button', { name: /Reverse/ }).click();
  await expect(best).toHaveText('1');

  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await page.getByRole('button', { name: `Play ${TITLE}`, exact: true }).click();
  await expect(best).toHaveText('1');
});

test('Flag Guess: a best stored without its mode still shows', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('polyarcade:v1:best:flag-guess', JSON.stringify({ v: 1, data: 40 }))
  );
  await openGame(page, TITLE);
  await expect(page.locator('.stage-best-pill .stage-hud-value')).toHaveText('40');
  await page.getByRole('button', { name: 'Back to Arcade catalog' }).click();
  await expect(page.locator('.game-card', { hasText: TITLE })).toContainText('40 flags');
});

test('Flag Guess: a flag that fails to load is tried again', async ({ page }) => {
  let blocked = true;
  await page.route(/assets\/.*\.svg/, (route) => (blocked ? route.abort() : route.continue()));
  await start(page, 'Reverse');
  // Put Serbia, one of the separate files, into the question
  await page.evaluate(() => {
    const key = 'polyarcade:v1:state:flag-guess';
    const s = JSON.parse(localStorage.getItem(key)!);
    const { run } = s.data;
    const at = run.deck.indexOf('rs');
    [run.deck[0], run.deck[at]] = [run.deck[at], run.deck[0]];
    run.question = { answer: 'rs', choices: ['rs', 'fr', 'it', 'jp'], picked: null };
    localStorage.setItem(key, JSON.stringify(s));
  });
  await page.reload();
  await unlock(page);
  await page.getByRole('button', { name: `Play ${TITLE}`, exact: true }).click();
  await expect(status(page)).toHaveText('Loading the flag…');
  blocked = false;
  await expect(status(page)).toHaveText('Which flag is it?', { timeout: 6000 });
});

for (const [width, height] of [[360, 640], [740, 360], [1280, 720]]) {
  for (const mode of ['Classic', 'Reverse'] as const) {
    test(`Flag Guess ${mode} fits at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await widenText(page);
      await openGame(page, TITLE);
      const modes = page.locator('.fg-mode-btn');
      for (let i = 0; i < 3; i++) await expect(modes.nth(i)).toBeInViewport({ ratio: 1 });
      await page.getByRole('button', { name: new RegExp(mode) }).click();
      await choose(page, false);
      const stage = (await page.locator('.stage-container').boundingBox())!;
      for (const sel of ['.fg-choice', '.fg-flag', '.fg-choice .fg-label', '.fg-status', '[data-act="next"]']) {
        for (const el of await page.locator(sel).all()) {
          const box = (await el.boundingBox())!;
          expect(box.height, sel).toBeGreaterThan(14);
          expect(box.y, sel).toBeGreaterThanOrEqual(stage.y);
          expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width);
          expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height);
        }
      }
      const flag = (await page.locator('.fg-flag').first().boundingBox())!;
      expect(flag.width / flag.height).toBeCloseTo(4 / 3, 1);
    });
  }
}

/** Opens the game with these flags waiting for practice. */
async function openWithMissed(page: Page, codes: string[], right = 0): Promise<void> {
  await page.addInitScript(
    ([list, n]) => {
      const key = 'polyarcade:v1:state:flag-guess';
      const missed = (list as string[]).map((code) => ({ code, mode: 'classic', right: n }));
      // Without the newer fields that an old save lacks
      const data = { v: 1, best: { classic: 5, reverse: 0 }, run: null, missed };
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    },
    [codes, right] as const
  );
  await openGame(page, TITLE);
}
const practiceBtn = (page: Page) => page.getByRole('button', { name: /^Practice/ });
const LONG_NAMES = ['st', 'cf', 'vc', 'ag', 'cd', 'pg', 'td', 'ro', 'ba', 'tt', 'ae', 'kn'];

for (const [width, height] of [[360, 640], [740, 360], [1280, 720]]) {
  test(`Flag Guess: missed flags lead to practice at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await widenText(page);
    await openGame(page, TITLE);
    await expect(practiceBtn(page)).toBeDisabled();
    await expect(practiceBtn(page)).toContainText('Nothing to practise now');
    await page.getByRole('button', { name: /Classic/ }).click();
    for (let i = 0; i < 3; i++) {
      await choose(page, false);
      await next(page).click();
    }
    const rows = page.locator('.fg-missed li');
    await expect(rows).toHaveCount(3);
    for (const row of await rows.all()) {
      await expect(row).toBeInViewport({ ratio: 1 });
      await expect(row).toContainText('You picked');
    }
    for (const btn of await page.locator('.fg-overlay button').all()) await expect(btn).toBeInViewport({ ratio: 1 });

    await page.getByRole('button', { name: 'Practise Missed Flags' }).click();
    await expect(page.locator('.fg-lives')).toHaveText('1 of 3');
    await expect(page.locator('.stage-best-pill .stage-hud-value')).toHaveText('—');
    await choose(page, true);
    await expect(page.locator('.fg-lives')).toHaveText('2 of 3');
    await choose(page, false);
    await next(page).click();
    await choose(page, true);
    await next(page).click();
    await expect(page.locator('.fg-overlay')).toContainText('You knew 2 of 3 flags. 3 flags still on your list.');
    await expect(page.locator('.fg-group li')).toHaveCount(3);
    const { best, practice, missed } = await saved(page);
    expect(best).toEqual({ classic: 0, reverse: 0 });
    expect(practice).toBeNull();
    expect(missed.map((m) => m.right).sort()).toEqual([0, 1, 1]);
    expect(await page.evaluate(() => localStorage.getItem('polyarcade:v1:best:flag-guess'))).toBeNull();
    await page.getByRole('button', { name: 'Change Mode' }).click();
    await expect(practiceBtn(page)).toContainText('3 flags waiting');
  });

  test(`Flag Guess: a full practice summary can be read at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await widenText(page);
    await openWithMissed(page, LONG_NAMES);
    await practiceBtn(page).click();
    for (let i = 0; i < LONG_NAMES.length; i++) {
      await choose(page, i % 2 === 0);
      if (i % 2) await next(page).click();
      else await expect.poll(async () => (await saved(page)).practice!.index).toBe(i + 1);
    }
    await expect(page.locator('.fg-group li')).toHaveCount(12);
    const again = page.getByRole('button', { name: 'Practise Again' });
    await again.scrollIntoViewIfNeeded();
    await expect(again).toBeInViewport({ ratio: 1 });
    const modal = page.locator('.fg-overlay .arcade-modal');
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });
}

test('Flag Guess: a flag answered right a second time is learnt, with the keyboard', async ({ page }) => {
  await openWithMissed(page, ['fr'], 1);
  await practiceBtn(page).click();
  const { answer, choices } = (await saved(page)).practice!.question;
  await expect(page.locator('.fg-name')).toHaveText('France'); // the other way round this time
  await page.keyboard.press(String(choices.indexOf(answer) + 1));
  await expect(status(page)).toHaveText('Yes, France! Learnt.');
  await page.keyboard.press(' ');
  await expect(page.getByRole('heading', { name: 'No missed flags left!' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practise Again' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change Mode' }).click();
  await expect(practiceBtn(page)).toBeDisabled();
  await expect(page.locator('.stage-best-pill .stage-hud-value')).toHaveText('5');
});

test('Flag Guess: practice survives a lock, a reload and R', async ({ page }) => {
  await openWithMissed(page, ['fr', 'td', 'jp']);
  await practiceBtn(page).click();
  await choose(page, true);
  await page.keyboard.press('Alt+c');
  await page.waitForTimeout(1300);
  expect((await saved(page)).practice!.index).toBe(0);
  await unlock(page);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved(page)).practice!.index).toBe(1);

  const before = await saved(page);
  await page.reload();
  await unlock(page);
  await page.getByRole('button', { name: `Play ${TITLE}`, exact: true }).click();
  await expect(page.locator('.fg-lives')).toHaveText('2 of 3');
  expect(await saved(page)).toEqual(before);

  const prompt = page.getByRole('heading', { name: 'End this practice?' });
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await page.locator('[data-act="new"]').click();
  await page.locator('.fg-root .arcade-modal').getByRole('button', { name: 'New Game' }).click();
  await expect(practiceBtn(page)).toContainText('3 flags waiting');
  expect((await saved(page)).missed).toEqual(before.missed);
});
