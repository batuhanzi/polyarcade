import './style.css';
import { createHiDPICanvas } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { formatFixed } from '../../core/i18n';
import { createGameLoop } from '../../core/loop';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { LEVELS } from './levels';
import { vehicleBoxes, type Input } from './physics';
import {
  GROUP_SIZE,
  isOpen,
  LEVEL_COUNT,
  nextInGroup,
  readProgress,
  starsFor,
  totalStars,
  withResult,
} from './progress';
import { drawLayout, drawScene, snapshot, type Snapshot } from './render';
import { createTry, GROUPS, HIT_LIMIT, isWrongWay, STEP, stepTry, type TryState } from './sim';
import { t } from './tr';

const GROUP_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const GROUP_RULE = { easy: '3 hits end a try', medium: '2 hits end a try', hard: '1 hit ends a try' } as const;

/** Small car parks are not blown up beyond this many pixels per metre */
const MAX_SCALE = 38;
/** Seconds between the end of a try and its result */
const RESULT_DELAY = 0.7;

type Action = 'gas' | 'reverse' | 'left' | 'right' | 'handbrake';

const KEYS: Readonly<Record<string, Action>> = {
  ArrowUp: 'gas',
  KeyW: 'gas',
  ArrowDown: 'reverse',
  KeyS: 'reverse',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'handbrake',
};

const LIST_MOVES: Readonly<Record<string, readonly [dx: number, dy: number]>> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
};

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = ''
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

function starRow(stars: number): HTMLSpanElement {
  const row = el('span', 'cpk-stars');
  row.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) row.append(el('span', i < stars ? 'is-on' : '', '★'));
  return row;
}

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const layout = document.createElement('canvas');
  const fx = new FxSystem();
  let theme: ThemePalette = ctx.getTheme();
  let destroyed = false;
  let shellPaused = false;

  let progress = readProgress(ctx.loadState<unknown>(null));
  let index = progress.last;
  let level = LEVELS[index];
  let st: TryState = createTry(level);
  let before: Snapshot = snapshot(st);
  let leftover = 0;
  let clock = 0;
  let resultIn = 0;
  let view = { scale: 1, x: 0, y: 0 };

  /** Keys and on-screen buttons held down, by their code */
  const held = new Map<string, Action>();
  const input = (): Input => {
    const on = new Set(held.values());
    return {
      gas: on.has('gas'),
      reverse: on.has('reverse'),
      left: on.has('left'),
      right: on.has('right'),
      handbrake: on.has('handbrake'),
    };
  };

  // =========================================================================
  // HUD
  // =========================================================================

  const makeButton = (label: string, variant: string, action: () => void): HTMLButtonElement => {
    const btn = el('button', `arcade-btn ${variant}`.trim(), label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      btn.blur();
      if (shellPaused) return;
      ctx.audio.playClick();
      action();
    });
    return btn;
  };

  const hud = el('div', 'cpk-hud');
  const pill = el('div', 'cpk-pill');
  const levelTag = el('span', 'cpk-level');
  const levelName = el('span', 'cpk-name');
  const hitDots = el('span', 'cpk-hits');
  const timeText = el('span', 'cpk-time');
  const targetText = el('span', 'cpk-target');
  pill.append(levelTag, levelName, hitDots, timeText, targetText);
  const levelsBtn = makeButton(t('Levels'), 'cpk-levels-btn', () => {
    if (!list) openList();
  });
  levelsBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  hud.append(pill, levelsBtn);

  const hint = el('div', 'cpk-hint');

  // Shown by CSS only when the main pointer is a finger
  const pad = el('div', 'cpk-pad');
  const padSides = [el('div', 'cpk-pad-side'), el('div', 'cpk-pad-side')];
  for (const [side, action, label, glyph] of [
    [0, 'left', t('Steer left'), '◀'],
    [0, 'right', t('Steer right'), '▶'],
    [1, 'reverse', t('Backward'), '▼'],
    [1, 'gas', t('Forward'), '▲'],
  ] as const) {
    const btn = el('button', 'cpk-pad-btn', glyph);
    btn.type = 'button';
    btn.setAttribute('aria-label', label);
    const code = `pad-${action}`;
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (playing()) held.set(code, action);
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      btn.addEventListener(event, () => held.delete(code));
    }
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    padSides[side].append(btn);
  }
  pad.append(...padSides);
  ctx.container.append(hud, hint, pad);

  const playing = (): boolean => !shellPaused && !list && !result && !st.result;

  const drivenSeconds = (): number => st.driven * STEP;
  const seconds = (value: number): string => formatFixed(value, 1);

  let hintText = '';
  const setHint = (text: string, tone = ''): void => {
    if (text + tone === hintText) return;
    hintText = text + tone;
    hint.className = `cpk-hint ${tone} ${text ? '' : 'is-hidden'}`.trim();
    if (text) hint.textContent = text;
  };

  /** The parts of the HUD that change while driving */
  const syncDriving = (): void => {
    const time = t('{n}s', { n: seconds(drivenSeconds()) });
    if (timeText.textContent !== time) timeText.textContent = time;
    timeText.classList.toggle('is-late', drivenSeconds() > level.target);

    if (st.result) setHint('');
    else if (st.held > 0) setHint(t('Hold still…'), 'is-good');
    else if (isWrongWay(level, st.vehicle)) {
      setHint(t('Wrong way round: the front must point along the arrow'), 'is-warn');
    } else {
      // New players need the keys first
      const keys =
        isTouch() || st.started ? '' : t('Steer {steer} · Drive {drive}', { steer: '← →', drive: '↑ ↓' });
      const tip = level.hint && drivenSeconds() < 9 ? t(level.hint) : '';
      setHint(index === 0 && keys && tip ? `${tip} ${keys}` : tip || keys);
    }
  };

  const syncHud = (): void => {
    levelTag.textContent = String(index + 1);
    levelTag.setAttribute('aria-label', t('Level {n}', { n: index + 1 }));
    levelName.textContent = t(level.name);
    targetText.textContent = t('Target {n}s', { n: level.target });
    const limit = HIT_LIMIT[level.group];
    const left = Math.max(0, limit - st.hits);
    hitDots.replaceChildren(
      ...Array.from({ length: limit }, (_, i) => el('span', i < left ? 'cpk-hit is-left' : 'cpk-hit'))
    );
    hitDots.setAttribute('role', 'img');
    hitDots.setAttribute('aria-label', t('Hits left before the try ends: {n}', { n: left }));
    ctx.onScoreUpdate(totalStars(progress.bests), t(GROUP_NAME[level.group]));
    syncDriving();
  };

  // =========================================================================
  // View
  // =========================================================================

  const computeView = (): void => {
    const sideways = isSidewaysPhone();
    const touch = isTouch();
    const top = sideways ? 8 : 58;
    const bottom = sideways ? 8 : touch ? 150 : 52;
    const side = sideways ? 148 : surface.width < 500 ? 6 : 20;
    const w = Math.max(80, surface.width - side * 2);
    const h = Math.max(80, surface.height - top - bottom);
    const scale = Math.min(w / level.width, h / level.height, MAX_SCALE);
    view = {
      scale,
      x: (surface.width - level.width * scale) / 2,
      y: top + (h - level.height * scale) / 2,
    };
    layout.width = surface.canvas.width;
    layout.height = surface.canvas.height;
    const c = layout.getContext('2d');
    if (!c) return;
    c.setTransform(surface.dpr * scale, 0, 0, surface.dpr * scale, surface.dpr * view.x, surface.dpr * view.y);
    drawLayout(c, level, theme);
  };

  const render = (): void => {
    const c = surface.ctx;
    c.save();
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, surface.width, surface.height);
    fx.shake.apply(c);
    c.drawImage(layout, 0, 0, surface.width, surface.height);
    c.save();
    c.translate(view.x, view.y);
    c.scale(view.scale, view.scale);
    const { reverse, handbrake, gas } = input();
    drawScene(
      c,
      {
        level,
        st,
        before,
        share: st.result ? 1 : leftover / STEP,
        braking: handbrake || (reverse && st.vehicle.speed > 0) || (gas && st.vehicle.speed < 0),
        time: clock,
      },
      theme
    );
    c.restore();
    fx.render(c);
    c.restore();
  };

  // =========================================================================
  // Level list and results
  // =========================================================================

  let list: HTMLElement | null = null;
  let result: HTMLElement | null = null;
  /** What Enter does while a result is open */
  let primary: (() => void) | null = null;

  const overlay = (className: string): readonly [HTMLElement, HTMLElement] => {
    held.clear();
    const layer = el('div', 'arcade-overlay');
    layer.addEventListener('pointerdown', (e) => e.stopPropagation());
    const modal = el('div', `arcade-modal ${className}`);
    layer.append(modal);
    ctx.container.append(layer);
    return [layer, modal];
  };

  const closeList = (): void => {
    list?.remove();
    list = null;
    if (result) result.hidden = false;
  };

  const closeResult = (): void => {
    result?.remove();
    result = null;
    primary = null;
  };

  const startLevel = (next: number): void => {
    closeList();
    closeResult();
    held.clear();
    fx.clear();
    index = next;
    level = LEVELS[index];
    st = createTry(level);
    before = snapshot(st);
    leftover = 0;
    resultIn = 0;
    if (progress.last !== index) {
      progress = { ...progress, last: index };
      ctx.saveState(progress);
    }
    computeView();
    syncHud();
    render();
  };

  const openList = (group = GROUPS.indexOf(level.group), focusTab = false): void => {
    list?.remove();
    if (result) result.hidden = true;
    const [layer, modal] = overlay('cpk-list');
    list = layer;
    const { bests } = progress;

    const tabs = el('div', 'cpk-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t('Difficulty'));
    const tabButtons = GROUPS.map((id, g) => {
      const btn = makeButton('', 'cpk-tab', () => openList(g, true));
      const stars = totalStars(bests.slice(g * GROUP_SIZE, (g + 1) * GROUP_SIZE));
      btn.append(el('span', '', t(GROUP_NAME[id])), el('small', '', `★ ${stars}/${GROUP_SIZE * 3}`));
      btn.setAttribute('aria-pressed', String(g === group));
      return btn;
    });
    tabs.append(...tabButtons);

    // The level being played, or where to go on in another group
    const current = Math.floor(index / GROUP_SIZE) === group && !bests[index] ? index : nextInGroup(bests, group);
    const grid = el('div', 'cpk-grid');
    const tiles = LEVELS.slice(group * GROUP_SIZE, (group + 1) * GROUP_SIZE).map((def, i) => {
      const n = group * GROUP_SIZE + i;
      const best = bests[n];
      const tile = makeButton('', 'cpk-tile', () => startLevel(n));
      tile.disabled = !isOpen(bests, n);
      tile.append(
        el('span', 'cpk-tile-num', String(n + 1)),
        el('span', 'cpk-tile-name', t(def.name)),
        tile.disabled ? el('span', 'cpk-lock') : starRow(best?.stars ?? 0),
        el('span', 'cpk-tile-time', best ? t('{n}s', { n: seconds(best.time) }) : '–')
      );
      const vars = { n: n + 1, name: t(def.name), stars: best?.stars ?? 0, time: seconds(best?.time ?? 0) };
      tile.setAttribute(
        'aria-label',
        tile.disabled
          ? t('Level {n}, {name}, locked', vars)
          : best
            ? t('Level {n}, {name}, {stars} of 3 stars, best {time}s', vars)
            : t('Level {n}, {name}, not finished yet', vars)
      );
      if (n === current) tile.setAttribute('aria-current', 'true');
      return tile;
    });
    grid.append(...tiles);

    const actions = el('div', 'arcade-modal-actions');
    actions.append(makeButton(t('Close'), '', closeList));
    modal.append(
      el('h2', '', t('Choose a Level')),
      tabs,
      el('p', 'cpk-rule', `${t(GROUP_RULE[GROUPS[group]])} · ${t('Finish the level before it to open the next one.')}`),
      grid,
      actions
    );
    layer.scrollTop = 0;
    if (focusTab) tabButtons[group].focus({ preventScroll: true });
    else tiles[current % GROUP_SIZE].focus({ preventScroll: true });
  };

  /** Arrow keys walk over the tiles, and between the tabs from above them */
  const moveInList = (dx: number, dy: number): void => {
    if (!list) return;
    const tabs = [...list.querySelectorAll<HTMLElement>('.cpk-tab')];
    const tiles = [...list.querySelectorAll<HTMLButtonElement>('.cpk-tile')];
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    const pressed = tabs.findIndex((tab) => tab.getAttribute('aria-pressed') === 'true');
    if (at >= 0) {
      if (dy > 0) tiles[0].focus();
      else if (dx !== 0) openList((pressed + dx + tabs.length) % tabs.length, true);
      return;
    }
    const columns = getComputedStyle(tiles[0].parentElement!).gridTemplateColumns.split(' ').length;
    const from = tiles.indexOf(document.activeElement as HTMLButtonElement);
    if (from < 0) {
      (tiles.find((tile) => tile.hasAttribute('aria-current')) ?? tiles[0]).focus();
      return;
    }
    const to = from + dx + dy * columns;
    if (to < 0) tabs[pressed].focus();
    else if (tiles[to] && !tiles[to].disabled) tiles[to].focus();
  };

  const openResult = (): void => {
    const parked = st.result === 'parked';
    const time = drivenSeconds();
    const old = progress.bests[index];
    const [layer, modal] = overlay('cpk-result');
    result = layer;
    const actions = el('div', 'arcade-modal-actions');
    const add = (label: string, action: () => void): void => {
      const first = actions.childElementCount === 0;
      if (first) primary = action;
      actions.append(makeButton(label, first ? 'arcade-btn-primary' : '', action));
    };
    const again = (): void => startLevel(index);

    if (parked) {
      const stars = starsFor(st.hits, time, level.target);
      const better = old !== null && (stars > old.stars || Math.round(time * 10) < Math.round(old.time * 10));
      progress = withResult(progress, index, { stars, time });
      ctx.saveState(progress);
      const total = totalStars(progress.bests);
      ctx.submitScore(total);
      ctx.onScoreUpdate(total, t(GROUP_NAME[level.group]));
      ctx.audio.playWin();

      if (better) modal.append(el('div', 'arcade-badge-best', t('★ New Best')));
      const row = starRow(stars);
      row.classList.add('is-big');
      row.setAttribute('role', 'img');
      row.removeAttribute('aria-hidden');
      row.setAttribute('aria-label', t('{n} of 3 stars', { n: stars }));
      const facts = el('ul', 'cpk-facts');
      for (const [done, text] of [
        [true, t('Parked')],
        [st.hits === 0, t('No hits')],
        [time <= level.target, t('Under {n}s', { n: level.target })],
      ] as const) {
        facts.append(el('li', done ? 'is-done' : '', text));
      }
      const best = progress.bests[index]!;
      modal.append(
        el('h2', '', t('Parked!')),
        row,
        facts,
        el('p', 'cpk-times', `${t('{n}s', { n: seconds(time) })} · ${t('Best {n}s', { n: seconds(best.time) })}`)
      );
      if (index % GROUP_SIZE < GROUP_SIZE - 1) add(t('Next Level'), () => startLevel(index + 1));
      else {
        modal.append(el('p', '', t('That was the last level of this group.')));
        if (index + 1 < LEVEL_COUNT) add(t('Levels'), () => openList(Math.floor(index / GROUP_SIZE) + 1));
      }
      add(t('Again'), again);
    } else {
      const person = st.result === 'person';
      modal.append(
        el('h2', '', t(person ? 'You hit a person' : 'Crashed')),
        el(
          'p',
          '',
          t(
            person
              ? 'Watch the crossing and wait until it is clear.'
              : level.group === 'hard'
                ? 'On hard, one hit ends the try.'
                : 'That was one hit too many.'
          )
        )
      );
      add(t('Try Again'), again);
    }
    if (![...actions.children].some((btn) => btn.textContent === t('Levels'))) add(t('Levels'), () => openList());
    modal.append(actions);
  };

  // =========================================================================
  // Loop
  // =========================================================================

  /** The front or back of the vehicle, on the screen: where the sparks fly */
  const noseOnScreen = (backwards: boolean): { x: number; y: number } => {
    const boxes = vehicleBoxes(st.vehicle, level.vehicle);
    const box = backwards ? boxes[boxes.length - 1] : boxes[0];
    const reach = backwards ? -box.hl : box.hl;
    return {
      x: view.x + (box.x + Math.cos(box.a) * reach) * view.scale,
      y: view.y + (box.y + Math.sin(box.a) * reach) * view.scale,
    };
  };

  const step = (): void => {
    before = snapshot(st);
    const backwards = st.vehicle.speed < 0;
    const wasInside = st.held > 0;
    const event = stepTry(level, st, input());
    if (st.held === 1 && !wasInside) ctx.audio.playPulse(2);
    if (event === null) return;
    if (event === 'end') {
      resultIn = RESULT_DELAY;
      held.clear();
    }
    if (st.result === 'parked') {
      const { x, y } = level.space;
      fx.shockwave(view.x + x * view.scale, view.y + y * view.scale, theme.success);
      return;
    }
    const spot = noseOnScreen(backwards);
    fx.burst(spot.x, spot.y, theme.danger, 14);
    fx.shakeScreen(6, 0.25);
    if (event === 'hit') fx.floatText(spot.x, spot.y - 14, t('Hit'), theme.danger);
    if (event === 'end') ctx.audio.playFail();
    else ctx.audio.playHit();
    syncHud();
  };

  const loop = createGameLoop((dt) => {
    clock += dt;
    fx.update(dt);
    if (!list && !result) {
      if (st.result) {
        resultIn -= dt;
        if (resultIn <= 0) openResult();
      } else {
        leftover += dt;
        while (leftover >= STEP && !st.result) {
          leftover -= STEP;
          step();
        }
      }
      syncDriving();
    }
    render();
  });

  // =========================================================================
  // Keyboard
  // =========================================================================

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyL') {
      if (e.repeat || (st.result && !result)) return;
      ctx.audio.playClick();
      if (list) closeList();
      else openList();
      return;
    }
    if (list) {
      const move = LIST_MOVES[e.code];
      if (move) {
        e.preventDefault();
        moveInList(...move);
      }
      return;
    }
    if (result) {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) {
        e.preventDefault();
        ctx.audio.playClick();
        primary?.();
      }
      return;
    }
    const action = KEYS[e.code];
    if (!action || st.result) return;
    e.preventDefault();
    held.set(e.code, action);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    held.delete(e.code);
  };
  const onBlur = (): void => held.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  startLevel(index);
  openList();
  loop.start();

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      held.clear();
      loop.stop();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      if (!destroyed) startLevel(index);
    },
    onEscape() {
      if (!list) return false;
      closeList();
      return true;
    },
    resize(w, h) {
      surface.resize(w, h);
      computeView();
      render();
    },
    onThemeChange(next) {
      theme = next;
      computeView();
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      closeList();
      closeResult();
      hud.remove();
      hint.remove();
      pad.remove();
      surface.destroy();
    },
  };
}
