import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers';

test('Ricochet Dash: the dash ends where the aim line ends', async ({ page }) => {
  // Everything spawns in the top left corner, out of the way of the dash
  await page.addInitScript(() => {
    Math.random = () => 0;
    const w = window as unknown as { __end: number[] | null; __player: number[] };
    w.__end = null;
    const proto = CanvasRenderingContext2D.prototype;
    const { arc, translate, rotate, scale } = proto;
    let moved: number[] = [];
    let turned = false;
    // Only the end of the aim line is a circle of this size
    proto.arc = function (x, y, r, a, b, ccw) {
      if (r === 6) w.__end = [x, y];
      arc.call(this, x, y, r, a, b, ccw);
    };
    // The ship is the only thing that is moved, turned and scaled in a row
    proto.translate = function (x, y) {
      moved = [x, y];
      turned = false;
      translate.call(this, x, y);
    };
    proto.rotate = function (a) {
      turned = true;
      rotate.call(this, a);
    };
    proto.scale = function (x, y) {
      if (turned) w.__player = moved;
      turned = false;
      scale.call(this, x, y);
    };
  });
  await openGame(page, 'Ricochet Dash');
  const read = (key: '__end' | '__player') =>
    page.evaluate((k) => (window as unknown as Record<string, number[]>)[k], key);
  const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  // Full power, down and to the right: three walls
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 190, y - 170, { steps: 5 });
  await expect.poll(() => read('__end')).toBeTruthy();
  await page.waitForTimeout(100);
  const end = await read('__end');
  await page.mouse.up();

  await page.waitForTimeout(400);
  let last: number[] = [];
  await expect
    .poll(
      async () => {
        const now = await read('__player');
        const still = now.join() === last.join();
        last = now;
        return still;
      },
      { timeout: 15_000, intervals: [200] }
    )
    .toBe(true);
  expect(Math.hypot(last[0] - end[0], last[1] - end[1])).toBeLessThan(10);
});

test.describe('touch', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  /** Whether a ball waits on the paddle: only then is the dashed launch arrow drawn */
  const watchArrow = (page: Page) =>
    page.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const { setLineDash } = proto;
      proto.setLineDash = function (segments) {
        if (Array.from(segments).join() === '5,5') {
          (window as unknown as { __arrowAt: number }).__arrowAt = performance.now();
        }
        setLineDash.call(this, segments);
      };
    });
  const waits = (page: Page) =>
    page.evaluate(
      () => performance.now() - (window as unknown as { __arrowAt: number }).__arrowAt < 300
    );

  test('Prism Breaker: moving the paddle does not launch, aiming above it does', async ({ page }) => {
    await watchArrow(page);
    await openGame(page, 'Prism Breaker');
    const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const drag = async (from: [number, number], to: [number, number]) => {
      const at = ([x, y]: [number, number]) => [{ x: box.x + x * box.width, y: box.y + y * box.height }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
      for (let i = 1; i <= 5; i++) {
        const mid = from.map((v, k) => v + ((to[k] - v) * i) / 5) as [number, number];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(mid) });
        await page.waitForTimeout(20);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500);
    };

    await drag([0.5, 0.93], [0.25, 0.93]);
    expect(await waits(page)).toBe(true);
    // Up and away from the paddle, still the same move
    await drag([0.25, 0.93], [0.7, 0.6]);
    expect(await waits(page)).toBe(true);
    await drag([0.5, 0.6], [0.6, 0.5]);
    expect(await waits(page)).toBe(false);
  });

  test('Prism Breaker: a tap on the paddle launches', async ({ page }) => {
    await watchArrow(page);
    await openGame(page, 'Prism Breaker');
    await expect.poll(() => waits(page)).toBe(true);
    const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.93);
    await expect.poll(() => waits(page)).toBe(false);
  });
});

test('Prism Breaker: a power-up is explained the first time only', async ({ page }) => {
  // Every prism drops a power-up, always a multi-ball
  await page.addInitScript(() => {
    Math.random = () => 0;
    const w = window as unknown as { __texts: string[]; __dropX: number; __ball: number[] };
    w.__texts = [];
    const { arc, fillText } = CanvasRenderingContext2D.prototype;
    // Power-ups and balls are the only circles of these sizes
    CanvasRenderingContext2D.prototype.arc = function (x, y, r, a, b, ccw) {
      const m = this.getTransform();
      const screenX = (m.a * x + m.e) / devicePixelRatio;
      if (r === 14) w.__dropX = screenX;
      if (r === 8) w.__ball = [screenX, y, y - (w.__ball?.[1] ?? 0)];
      arc.call(this, x, y, r, a, b, ccw);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, max) {
      if (!w.__texts.includes(text)) w.__texts.push(text);
      if (max === undefined) fillText.call(this, text, x, y);
      else fillText.call(this, text, x, y, max);
    };
  });
  const seen = (text: string) =>
    page.evaluate((t) => (window as unknown as { __texts: string[] }).__texts.includes(t), text);
  // Meets the ball when it comes down and otherwise waits under a power-up, until one is caught
  const play = async () => {
    await openGame(page, 'Prism Breaker');
    const box = (await page.locator('.stage-container canvas').first().boundingBox())!;
    const y = box.y + box.height * 0.8;
    for (let i = 0; i < 400 && !(await seen('MULTI-BALL!')); i++) {
      if (i % 20 === 0) await page.keyboard.press('Space');
      const x = await page.evaluate(() => {
        const w = window as unknown as { __dropX?: number; __ball: number[] };
        const [ballX, ballY, fall] = w.__ball;
        const at = ballY > 300 && fall > 0 ? ballX : (w.__dropX ?? ballX);
        w.__dropX = undefined;
        return at;
      });
      await page.mouse.move(box.x + x, y);
      await page.waitForTimeout(40);
    }
    expect(await seen('MULTI-BALL!')).toBe(true);
  };
  const text = 'Multi-ball: two more balls';
  await play();
  await expect.poll(() => seen(text)).toBe(true);
  await play();
  await page.waitForTimeout(300);
  expect(await seen(text)).toBe(false);
});
