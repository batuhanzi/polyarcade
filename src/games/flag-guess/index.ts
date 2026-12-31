import { openConfirm } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { COUNTRIES } from './countries';
import { countryName } from './countries-tr';
import {
  LIVES,
  MODES,
  addMissed,
  answer,
  answerPractice,
  isOver,
  nextPractice,
  nextQuestion,
  practiceResult,
  readSave,
  startPractice,
  startRun,
  type Mode,
  type Round,
  type Run,
} from './quiz';
import { t, type Text } from './tr';
import './style.css';

const FLAG_URLS = import.meta.glob<string>('./flags/*.svg', {
  query: '?url',
  import: 'default',
  eager: true,
});
const flagUrl = (code: string): string => FLAG_URLS[`./flags/${code}.svg`];

/** A right answer moves on by itself after this long */
const NEXT_DELAY_MS = 900;

const MODE_TEXT: Record<Mode, { name: Text; hint: Text }> = {
  classic: { name: 'Classic', hint: 'See a flag, pick the country' },
  reverse: { name: 'Reverse', hint: 'See a country, pick the flag' },
};
const LIFE_SVG =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17.5 2.5 9.5v-4L5.5 3h2L10 5.5 12.5 3h2l3 2.5v4z"/></svg>';

const askText = (mode: Mode): string =>
  mode === 'classic' ? t('Which country is this?') : t('Which flag is it?');
const count = (n: number): string => t(n === 1 ? '{n} flag' : '{n} flags', { n });

export function createGame(ctx: GameContext): GameInstance {
  let destroyed = false;
  let shellPaused = false;
  const save = readSave(ctx.loadState<unknown>(null));
  const current = (): Run | Round | null => save.run ?? save.practice;

  let nextTimer: number | null = null;
  /** The restart question; the menu and the result card are part of the screen instead */
  let closeConfirm: (() => void) | null = null;
  let card: HTMLElement | null = null;

  // =========================================================================
  // DOM
  // =========================================================================
  const root = document.createElement('div');
  root.className = 'fg-root';
  root.innerHTML = `
    <div class="fg-layout">
      <div class="fg-top">
        <span class="fg-mode"></span>
        <span class="fg-lives" role="img"></span>
        <button type="button" class="arcade-btn arcade-btn-sm" data-act="new">${t('New Game')}</button>
      </div>
      <div class="fg-ask"></div>
      <div class="fg-choices" role="group" aria-label="${t('Choices')}"></div>
      <div class="fg-foot">
        <p class="fg-status" role="status"></p>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="next">${t('Next')}</button>
      </div>
    </div>`;
  ctx.container.appendChild(root);
  const find = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const layout = find('.fg-layout');
  const askEl = find('.fg-ask');
  const choicesEl = find('.fg-choices');
  const statusEl = find('.fg-status');
  const livesEl = find('.fg-lives');
  const nextBtn = find<HTMLButtonElement>('[data-act="next"]');

  // The text alternative must not give the answer away
  const flagImg = (code: string, alt: string): string =>
    `<span class="fg-flag"><img src="${flagUrl(code)}" alt="${alt}" draggable="false"></span>`;

  // =========================================================================
  // Rendering
  // =========================================================================
  function renderTop(): void {
    const { run, practice } = save;
    layout.hidden = !run && !practice;
    if (practice) {
      const { learnt, once } = practiceResult(practice, save.missed);
      const at = { n: practice.index + 1, total: practice.deck.length };
      find('.fg-mode').textContent = t('Practice');
      livesEl.setAttribute('aria-label', t('Flag {n} of {total}', at));
      livesEl.textContent = t('{n} of {total}', at);
      // Practice has no best
      ctx.showBest(null);
      ctx.onScoreUpdate(learnt.length + once.length);
      return;
    }
    if (!run) {
      // The menu belongs to neither mode, so it shows the higher best. Without one, the header
      // keeps what it has: a best stored without its mode is still worth showing.
      const top = Math.max(save.best.classic, save.best.reverse);
      if (top > 0) ctx.showBest(top);
      return;
    }
    ctx.showBest(save.best[run.mode] || null);
    find('.fg-mode').textContent = t(MODE_TEXT[run.mode].name);
    livesEl.setAttribute('aria-label', t('{n} of {total} lives left', { n: run.lives, total: LIVES }));
    livesEl.innerHTML = Array.from({ length: LIVES }, (_, i) =>
      i < run.lives ? LIFE_SVG : LIFE_SVG.replace('<svg', '<svg class="is-lost"')
    ).join('');
    ctx.onScoreUpdate(run.score);
  }

  /** Draws a new question. After an answer, showAnswer adds to it. */
  function renderQuestion(): void {
    const round = current();
    if (!round) return;
    const { question, mode } = round;
    layout.classList.toggle('is-reverse', mode === 'reverse');
    askEl.innerHTML =
      mode === 'classic'
        ? flagImg(question.answer, t('Flag to name'))
        : `<h2 class="fg-name">${countryName(question.answer)}</h2>`;
    choicesEl.innerHTML = question.choices
      .map((code, i) => {
        const body =
          mode === 'classic'
            ? `<span class="fg-label">${countryName(code)}</span>`
            : flagImg(code, t('Flag {n}', { n: i + 1 }));
        return `<button type="button" class="fg-choice" data-code="${code}"><span class="fg-key" aria-hidden="true">${i + 1}</span>${body}</button>`;
      })
      .join('');
    statusEl.textContent = askText(mode);
    nextBtn.hidden = true;
    if (question.picked !== null) showAnswer();
    // Larger flags are separate files: fetch the ones that may be needed next
    for (const code of [...question.choices, round.deck[round.index + 1]]) {
      if (code) new Image().src = flagUrl(code);
    }
  }

  function showAnswer(): void {
    const round = current()!;
    const { question, mode } = round;
    const isRight = question.picked === question.answer;
    choicesEl.querySelectorAll<HTMLButtonElement>('.fg-choice').forEach((btn) => {
      const code = btn.dataset.code!;
      btn.setAttribute('aria-disabled', 'true');
      btn.classList.toggle('is-right', code === question.answer);
      btn.classList.toggle('is-wrong', !isRight && code === question.picked);
      btn.classList.toggle('is-other', code !== question.answer && code !== question.picked);
      // After a mistake, show which flag belongs to which name
      if (isRight) return;
      if (mode === 'classic') btn.insertAdjacentHTML('beforeend', flagImg(code, ''));
      else btn.insertAdjacentHTML('beforeend', `<span class="fg-label">${countryName(code)}</span>`);
    });
    const right = countryName(question.answer);
    const picked = countryName(question.picked!);
    statusEl.textContent = isRight
      ? t('Yes, {country}!', { country: right }) +
        (save.practice && !save.missed.some((m) => m.code === question.answer) ? ` ${t('Learnt.')}` : '')
      : mode === 'classic'
        ? t('That is {right}, not {picked}.', { right, picked })
        : t('You picked {country}.', { country: picked });
    nextBtn.hidden = isRight && !isOver(round);
    nextBtn.textContent = isOver(round) ? t('See Result') : t('Next');
  }

  // =========================================================================
  // Playing
  // =========================================================================
  const isBlocked = (): boolean => destroyed || shellPaused || closeConfirm !== null || card !== null;

  function store(): void {
    ctx.saveState(save);
  }

  function pick(code: string): void {
    const { run, practice, missed } = save;
    if (isBlocked()) return;
    const isRight = run ? answer(run, code) : practice && answerPractice(practice, missed, code);
    if (isRight === null) return;
    if (run && !isRight) addMissed(missed, run.question.answer, run.mode);
    store();
    renderTop();
    showAnswer();
    if (isRight) ctx.audio.playScore(1);
    else ctx.audio.playFail();
    scheduleNext();
  }

  /** Right answers move on by themselves; after a mistake the player decides when. */
  function scheduleNext(): void {
    stopNext();
    const round = current();
    if (isBlocked() || !round || round.question.picked !== round.question.answer || isOver(round)) return;
    nextTimer = window.setTimeout(goNext, NEXT_DELAY_MS);
  }

  function stopNext(): void {
    if (nextTimer !== null) window.clearTimeout(nextTimer);
    nextTimer = null;
  }

  function goNext(): void {
    stopNext();
    const { run, practice } = save;
    const round = current();
    if (isBlocked() || !round || round.question.picked === null) return;
    if (isOver(round)) {
      if (run) finish();
      else finishPractice();
      return;
    }
    if (run) nextQuestion(run);
    else nextPractice(round, save.missed);
    store();
    if (practice) renderTop();
    renderQuestion();
  }

  /** Keeps the score of a run that is ending. Returns whether it is a best for its mode. */
  function recordScore(): boolean {
    const { run, best } = save;
    if (!run || run.score === 0) return false;
    const isBest = run.score > best[run.mode];
    if (isBest) best[run.mode] = run.score;
    ctx.submitScore(run.score);
    ctx.showBest(best[run.mode]);
    return isBest;
  }

  function begin(mode: Mode | 'practice'): void {
    closeCard();
    if (mode === 'practice') save.practice = startPractice(save.missed);
    else save.run = startRun(mode);
    store();
    renderTop();
    renderQuestion();
  }

  // =========================================================================
  // Menu, result and restart question
  // =========================================================================
  function closeCard(): void {
    card?.remove();
    card = null;
  }

  function openCard(label: string, html: string, onAct: (act: string) => void): void {
    closeCard();
    const overlay = document.createElement('div');
    overlay.className = 'arcade-overlay fg-overlay';
    overlay.innerHTML = `<div class="arcade-modal" role="dialog" aria-label="${label}">${html}</div>`;
    overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
    overlay.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
      if (!btn || shellPaused) return;
      btn.blur();
      ctx.audio.playClick();
      onAct(btn.dataset.act!);
    });
    root.appendChild(overlay);
    card = overlay;
  }

  function openMenu(): void {
    stopNext();
    save.run = null;
    save.practice = null;
    store();
    renderTop();
    ctx.onScoreUpdate(0);
    const buttons = MODES.map((mode) => {
      const { name, hint } = MODE_TEXT[mode];
      const art =
        mode === 'classic'
          ? '<i class="is-flag"></i><i></i><i></i>'
          : '<i></i><i class="is-flag"></i><i class="is-flag"></i>';
      const best = save.best[mode] ? t('Best: {flags}', { flags: count(save.best[mode]) }) : t('Not played yet');
      return `<button type="button" class="fg-mode-btn" data-act="${mode}">
        <span class="fg-art is-${mode}" aria-hidden="true">${art}</span>
        <span><b>${t(name)}</b><small>${t(hint)}</small><small>${best}</small></span></button>`;
    });
    const waiting = save.missed.length;
    buttons.push(`<button type="button" class="fg-mode-btn" data-act="practice" ${waiting ? '' : 'disabled'}>
        <span class="fg-art is-practice" aria-hidden="true">${waiting ? flagImg(save.missed[0].code, '') : '<i class="is-flag"></i>'}</span>
        <span><b>${t('Practice')}</b><small>${t('Flags you got wrong, no lives')}</small><small>${waiting ? t('{flags} waiting', { flags: count(waiting) }) : t('Nothing to practise now')}</small></span></button>`);
    openCard(
      t('New Flag Guess game'),
      `<h2>${t('Flag Guess')}</h2><p>${t('Three lives. The flags get harder as you go.')}</p>
      <div class="fg-modes">${buttons.join('')}</div>`,
      (act) => begin(act as Mode | 'practice')
    );
  }

  function finish(): void {
    const { run } = save;
    if (!run) return;
    const { mode, score, lives, mistakes } = run;
    const before = save.best[mode];
    const isBest = recordScore();
    // The run is over, so reopening the game starts at the menu
    save.run = null;
    store();
    if (lives > 0 || isBest) ctx.audio.playWin();
    const title = lives > 0 ? t('You went around the world!') : t('Out of lives');
    const total = COUNTRIES.length;
    const text =
      lives > 0
        ? t('All {total} flags seen, and you knew {score} of them.', { total, score })
        : t(mode === 'classic' ? 'You knew {flags} in Classic mode.' : 'You knew {flags} in Reverse mode.', {
            flags: count(score),
          });
    const bestLine = isBest || before === 0 ? '' : ` ${t('Your best is {n}.', { n: before })}`;
    const rows = mistakes.map(({ code, picked }) => {
      const wrong = countryName(picked);
      return `<li>${flagImg(code, '')}<span><b>${countryName(code)}</b>
        <small>${t('You picked')} ${flagImg(picked, '')} ${wrong}</small></span></li>`;
    });
    const missedList = rows.length ? `<ul class="fg-missed" aria-label="${t('Flags you missed')}">${rows.join('')}</ul>` : '';
    openCard(
      title,
      `${isBest ? `<span class="arcade-badge-best">${t('New best')}</span>` : ''}
      <h2>${title}</h2><p>${text}${bestLine}</p>
      ${missedList}
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="menu">${t('Change Mode')}</button>
        ${mistakes.length ? `<button type="button" class="arcade-btn" data-act="practice">${t('Practise Missed Flags')}</button>` : ''}
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="again">${t('Play Again')}</button>
      </div>`,
      (act) => (act === 'again' ? begin(mode) : act === 'practice' ? begin(act) : openMenu())
    );
  }

  function finishPractice(): void {
    const { practice, missed } = save;
    if (!practice) return;
    const { learnt, once, wrong } = practiceResult(practice, missed);
    save.practice = null;
    store();
    if (learnt.length > 0) ctx.audio.playWin();
    const title = missed.length === 0 ? t('No missed flags left!') : t('Practice done');
    const right = learnt.length + once.length;
    const total = practice.deck.length;
    const waiting = missed.length === 0 ? '' : ` ${t('{flags} still on your list.', { flags: count(missed.length) })}`;
    const group = (label: string, codes: readonly string[]): string =>
      codes.length === 0
        ? ''
        : `<h3>${label}</h3><ul class="fg-group">${codes
            .map((code) => `<li>${flagImg(code, '')}<span>${countryName(code)}</span></li>`)
            .join('')}</ul>`;
    openCard(
      title,
      `<h2>${title}</h2><p>${t('You knew {right} of {flags}.', { right, flags: count(total) })}${waiting}</p>
      ${group(t('Learnt'), learnt)}${group(t('Right, once more to go'), once)}${group(t('Not yet'), wrong)}
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="menu">${t('Change Mode')}</button>
        ${missed.length ? `<button type="button" class="arcade-btn arcade-btn-primary" data-act="practice">${t('Practise Again')}</button>` : ''}
      </div>`,
      (act) => (act === 'practice' ? begin(act) : openMenu())
    );
  }

  function requestNewGame(): void {
    if (closeConfirm) return;
    const { run } = save;
    const round = current();
    if (!round || (round.index === 0 && round.question.picked === null)) {
      openMenu();
      return;
    }
    // The last answer already ended this round, so there is nothing to lose
    if (isOver(round)) {
      recordScore();
      openMenu();
      return;
    }
    stopNext();
    const done = (startNew: boolean) => (): void => {
      closeConfirm = null;
      ctx.audio.playClick();
      if (startNew) {
        recordScore();
        openMenu();
      } else {
        scheduleNext();
      }
    };
    closeConfirm = openConfirm(root, {
      title: run ? t('Start a new game?') : t('End this practice?'),
      message: run
        ? t('This run ends here. Your score of {flags} still counts.', { flags: count(run.score) })
        : t('Your answers so far are kept. The other flags stay on your list.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('New Game'),
      onCancel: done(false),
      onConfirm: done(true),
    });
  }

  // =========================================================================
  // Input
  // =========================================================================
  layout.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!btn || isBlocked()) return;
    if (e.detail > 0) btn.blur();
    if (btn.dataset.code) pick(btn.dataset.code);
    else if (btn.dataset.act === 'next') goNext();
    else if (btn.dataset.act === 'new') requestNewGame();
  });

  // Without its picture a question cannot be answered, so keep trying (error does not bubble)
  layout.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (current()?.question.picked === null) statusEl.textContent = t('Loading the flag…');
      window.setTimeout(() => {
        if (!destroyed && img.isConnected) img.src = String(img.src);
      }, 2000);
    },
    true
  );
  layout.addEventListener(
    'load',
    () => {
      const round = current();
      if (round?.question.picked === null) statusEl.textContent = askText(round.mode);
    },
    true
  );

  layout.addEventListener('keydown', (e) => {
    // The stage blocks Space for games; here it presses the focused button
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) e.stopPropagation();
  });

  function onKeyDown(e: KeyboardEvent): void {
    if (isBlocked() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[1-4]$/.test(e.key)) {
      const code = current()?.question.choices[Number(e.key) - 1];
      if (code) pick(code);
    } else if (e.key === 'Enter' || e.key === ' ') {
      // A focused button already gets its own press
      if (!(e.target instanceof HTMLButtonElement)) goNext();
    }
  }
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // Start: carry on with a saved run or practice, or choose a mode
  // =========================================================================
  if (current()) {
    renderTop();
    renderQuestion();
    scheduleNext();
  } else {
    openMenu();
  }

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      stopNext();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      scheduleNext();
    },
    restart() {
      if (!destroyed) requestNewGame();
    },
    onEscape() {
      if (!closeConfirm) return false;
      closeConfirm();
      closeConfirm = null;
      scheduleNext();
      return true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopNext();
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}
