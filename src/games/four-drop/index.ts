import { createBoardPanel } from '../../core/board/panel';
import { matchSummary, scoreMatch, type GameResult, type Match } from '../../core/board/match';
import { openOverlay, openSetupCard, type MatchLength } from '../../core/board/setup';
import { createThinker } from '../../core/board/thinker';
import { openConfirm } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { LEVELS, chooseColumn } from './ai';
import {
  COLS,
  FourDropGame,
  PURPLE,
  ROWS,
  YELLOW,
  cellAt,
  columnHeight,
  restoreGame,
  type Color,
  type SavedFourDrop,
} from './game';
import './style.css';
import type { ThinkRequest } from './worker';
import { t } from './tr';

type Side = 'yellow' | 'purple' | 'random';

/** Leaves time to see the last disc land and the winning line */
const RESULT_DELAY_MS = 900;

const colorName = (color: number): 'yellow' | 'purple' => (color === YELLOW ? 'yellow' : 'purple');
const discHtml = (color: Color): string => `<span class="fd-disc is-${colorName(color)}" aria-hidden="true"></span>`;

/** Kept while the page is open, so the next New Game card starts with it */
let lastMatchLength: MatchLength = 1;

export function createGame(ctx: GameContext): GameInstance {
  let destroyed = false;
  let shellPaused = false;

  let game = new FourDropGame();
  let level = 1;
  let color: Color = YELLOW;
  let side: Side = 'yellow';
  let started = false;
  /** Results of the match's earlier games; null when this is a single game */
  let earlier: GameResult[] | null = null;

  /** Position shown on the board; follows the game unless the player steps back */
  let viewPly = 0;
  /** Column under the pointer or the keyboard focus, or -1 */
  let aimed = -1;
  /** Pointer that is pressing the board; its disc drops on release */
  let pressId: number | null = null;

  const thinker = createThinker<ThinkRequest, number | null>({
    createWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    fallback: (r) => chooseColumn(r.moves, r.level, Math.random, 300),
    minMs: 650,
  });

  /** Closes the open prompt (setup excluded: a game has to be chosen there) */
  let closePrompt: (() => void) | null = null;
  let closeSetup: (() => void) | null = null;
  /** Set from the end of a game until its result prompt opens */
  let pendingResult: { isBest: boolean; timer: number | null } | null = null;

  // =========================================================================
  // DOM
  // =========================================================================
  const panel = createBoardPanel({
    boardLabel: t('Four Drop board'),
    onShowPly: (ply) => {
      if (started && !shellPaused) showPly(ply);
    },
    onNewGame: () => {
      if (!started || shellPaused) return;
      if (isBetweenGames()) nextGame();
      else requestNewGame();
    },
  });
  const { root, boardEl, topEl, bottomEl } = panel;
  root.classList.add('fd-root');
  ctx.container.appendChild(root);
  const newGameBtn = root.querySelector<HTMLElement>('[data-nav="new"]')!;

  // From back to front: discs, the board face with its holes, marks, column buttons
  boardEl.innerHTML = `
    <div class="fd-layer" data-el="discs"></div>
    <div class="fd-layer fd-ghost" hidden></div>
    <div class="fd-layer fd-face"></div>
    <div class="fd-layer" data-el="marks"></div>`;
  const discsEl = boardEl.querySelector<HTMLElement>('[data-el="discs"]')!;
  const ghostEl = boardEl.querySelector<HTMLElement>('.fd-ghost')!;
  const marksEl = boardEl.querySelector<HTMLElement>('[data-el="marks"]')!;

  const columnEls = Array.from({ length: COLS }, (_, col) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fd-col';
    btn.dataset.col = String(col);
    btn.innerHTML = `<span aria-hidden="true">${col + 1}</span>`;
    // Pointer presses are handled on the board; this is Enter, Space or a screen reader
    btn.addEventListener('click', (e) => {
      if (e.detail === 0) chooseColumnToDrop(col);
    });
    btn.addEventListener('focus', () => {
      setTabStop(col);
      aim(col);
    });
    btn.addEventListener('blur', () => aim(-1));
    boardEl.appendChild(btn);
    return btn;
  });

  /** The one column Tab reaches; Left and Right move it */
  function setTabStop(col: number): void {
    columnEls.forEach((btn, i) => (btn.tabIndex = i === col ? 0 : -1));
  }
  setTabStop(3);

  // =========================================================================
  // Best of three
  // =========================================================================
  /** The finished game from the player's side */
  const resultNow = (): GameResult => ((game.outcome!.winner ?? 0) * color) as GameResult;

  /** The match with the game on the board counted in once it is over; null for a single game */
  function matchNow(): Match | null {
    return earlier && scoreMatch(game.outcome === null ? earlier : [...earlier, resultNow()]);
  }

  /** The game is over but its match goes on */
  const isBetweenGames = (): boolean => game.outcome !== null && matchNow()?.over === false;

  function winsHtml(isPlayer: boolean): string {
    const match = matchNow();
    return match ? `<span class="bd-wins">${t('Wins {n}', { n: isPlayer ? match.you : match.computer })}</span>` : '';
  }

  // =========================================================================
  // Rendering
  // =========================================================================
  const isLive = (): boolean => viewPly === game.history.length;
  const canMove = (): boolean =>
    started && !shellPaused && !closePrompt && isLive() && !game.outcome && game.turn === color;

  function place(node: HTMLElement, cell: number): void {
    node.style.left = `${((cell % COLS) * 100) / COLS}%`;
    node.style.top = `${((ROWS - 1 - Math.floor(cell / COLS)) * 100) / ROWS}%`;
  }

  function addCell(layer: HTMLElement, cell: number, className: string, html = ''): HTMLElement {
    const node = document.createElement('div');
    node.className = `fd-cell ${className}`;
    node.innerHTML = html;
    place(node, cell);
    layer.appendChild(node);
    return node;
  }

  function columnLabel(col: number, height: number, board: Int8Array): string {
    if (height === 0) return t('Column {n}, empty', { n: col + 1 });
    const discs = Array.from({ length: height }, (_, row) => t(colorName(board[cellAt(col, row)])));
    const text =
      height === ROWS
        ? 'Column {n}, full. From the bottom: {discs}'
        : 'Column {n}, {height} of {rows}. From the bottom: {discs}';
    return t(text, { n: col + 1, height, rows: ROWS, discs: discs.join(', ') });
  }

  /** `falling` animates the newest disc on the board. */
  function renderBoard(falling: boolean): void {
    const board = game.boardAt(viewPly);
    const newest = viewPly > 0 ? game.history[viewPly - 1] : -1;
    const line = isLive() ? (game.outcome?.line ?? []) : [];
    discsEl.replaceChildren();
    marksEl.replaceChildren();
    for (const cell of game.history.slice(0, viewPly)) {
      const node = addCell(discsEl, cell, '', discHtml(board[cell] as Color));
      if (line.length > 0 && !line.includes(cell)) node.classList.add('is-dim');
      if (cell === newest && falling) drop(node, ROWS - Math.floor(cell / COLS));
    }
    if (line.length > 0) line.forEach((cell) => addCell(marksEl, cell, 'fd-win'));
    else if (newest >= 0) addCell(marksEl, newest, 'fd-last');

    columnEls.forEach((btn, col) => {
      const height = columnHeight(board, col);
      btn.setAttribute('aria-label', columnLabel(col, height, board));
      btn.classList.toggle('is-full', height === ROWS);
    });
    renderGhost();
  }

  function drop(node: HTMLElement, rows: number): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    node.animate(
      [
        { transform: `translateY(${-rows * 100}%)`, easing: 'cubic-bezier(0.5, 0, 0.9, 0.7)' },
        { transform: 'none', offset: 0.75, easing: 'ease-out' },
        { transform: 'translateY(-9%)', offset: 0.87, easing: 'ease-in' },
        { transform: 'none' },
      ],
      { duration: 160 + 45 * rows }
    );
  }

  /** Shows where a disc in the aimed column would land. */
  function renderGhost(): void {
    const cell = aimed >= 0 && canMove() ? game.landing(aimed) : -1;
    ghostEl.hidden = cell < 0;
    columnEls.forEach((btn, col) => btn.classList.toggle('is-aimed', cell >= 0 && col === aimed));
    if (cell < 0) return;
    ghostEl.replaceChildren();
    addCell(ghostEl, cell, '', discHtml(color));
  }

  function aim(col: number): void {
    if (col === aimed) return;
    aimed = col;
    renderGhost();
  }

  function sideHtml(who: Color): string {
    const name = who === color ? t('You') : t('Computer · {level}', { level: t(LEVELS[level - 1].name) });
    const note = who === YELLOW && viewPly === 0 ? `<span class="fd-first">${earlier ? t('1st') : t('goes first')}</span>` : '';
    return `${discHtml(who)}<span class="bd-side-name">${name}</span>${note}${winsHtml(who === color)}`;
  }

  function statusText(): string {
    if (!started) return t('Choose a level to begin');
    if (!isLive()) return t('Looking back: move {n} of {total}', { n: viewPly, total: game.history.length });
    const { outcome } = game;
    if (outcome) {
      if (outcome.winner === null) return t('Draw: the board is full');
      return outcome.winner === color ? t('Four in a row. You win!') : t('Four in a row. The computer wins');
    }
    if (game.turn !== color) return t('Computer is thinking…');
    const last = game.moves.at(-1);
    return last === undefined ? t('Your move') : t('Computer played {n}. Your move', { n: last + 1 });
  }

  function render(falling = false): void {
    renderBoard(falling);
    topEl.innerHTML = sideHtml(-color as Color);
    bottomEl.innerHTML = sideHtml(color);
    panel.setStatus(statusText(), started && !isLive());
    newGameBtn.textContent = isBetweenGames() ? t('Next Game') : t('New Game');
    panel.setMoves(game.moves.map((col) => String(col + 1)), viewPly);
  }

  // =========================================================================
  // Playing
  // =========================================================================
  function save(): void {
    const data: SavedFourDrop = { v: 1, level, color, moves: game.moves };
    if (earlier) data.match = earlier;
    ctx.saveState(data);
  }

  function playColumn(col: number): void {
    const wasLive = isLive();
    if (!game.play(col)) return;
    save();
    if (wasLive) viewPly = game.history.length;
    render(wasLive);
    if (game.outcome) {
      finish();
      return;
    }
    ctx.audio.playBounce(0.6);
    think();
  }

  function think(): void {
    thinker.stop();
    if (destroyed || shellPaused || !started || game.outcome || game.turn === color) return;
    thinker.ask({ moves: game.moves, level }, (col) => {
      if (col !== null) playColumn(col);
    });
  }

  /** While looking back at a game that is still going, using the board returns to it. */
  function returnToGame(): boolean {
    if (!started || shellPaused || closePrompt || game.outcome || isLive()) return false;
    showPly(game.history.length);
    return true;
  }

  function chooseColumnToDrop(col: number): void {
    if (!returnToGame() && canMove()) playColumn(col);
  }

  function showPly(ply: number): void {
    const next = Math.max(0, Math.min(game.history.length, ply));
    if (next === viewPly) return;
    const forward = next === viewPly + 1;
    pressId = null;
    viewPly = next;
    render(forward);
  }

  // =========================================================================
  // Prompts
  // =========================================================================
  function dismissPrompt(): void {
    closePrompt?.();
    closePrompt = null;
  }

  function finish(): void {
    dismissPrompt(); // the computer can end the game while the restart question is open
    const won = game.outcome!.winner === color;
    const match = matchNow();
    // In a match only winning the match counts
    const isBest = (match ? match.over && match.leader === 1 : won) && ctx.submitScore(level);
    if (won) ctx.audio.playWin();
    else ctx.audio.playFail();
    pendingResult = { isBest, timer: null };
    scheduleResult();
  }

  function scheduleResult(): void {
    if (!pendingResult || pendingResult.timer !== null) return;
    const { isBest } = pendingResult;
    pendingResult.timer = window.setTimeout(() => {
      pendingResult = null;
      openResult(isBest);
    }, RESULT_DELAY_MS);
  }

  /** Stops the countdown to the result prompt; scheduleResult starts it again. */
  function holdResult(): void {
    if (pendingResult?.timer == null) return;
    window.clearTimeout(pendingResult.timer);
    pendingResult.timer = null;
  }

  function openResult(isBest: boolean): void {
    const { winner } = game.outcome!;
    const opponent = { n: level, name: t(LEVELS[level - 1].name) };
    const match = matchNow();
    const summary = match && matchSummary(match, resultNow());
    const [gameTitle, text] =
      winner === null
        ? [t('Draw'), t('The board is full and nobody has four in a row.')]
        : winner === color
          ? [t('You win!'), t('Four in a row. You beat level {n}, {name}.', opponent)]
          : [t('The computer wins'), t('Four in a row for level {n}, {name}.', opponent)];
    const title = summary?.title ?? gameTitle;
    const overlay = openOverlay(root, `<div class="arcade-modal" role="dialog" aria-label="${title}">
      ${isBest ? `<span class="arcade-badge-best">${t('New highest level')}</span>` : ''}
      <h2>${title}</h2><p>${text}</p>${summary ? `<p>${summary.text}</p>` : ''}
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="review">${t('Review Game')}</button>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="new">${isBetweenGames() ? t('Next Game') : t('New Game')}</button>
      </div></div>`);
    closePrompt = () => overlay.remove();
    overlay.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (!act) return;
      ctx.audio.playClick();
      dismissPrompt();
      if (act !== 'new') return;
      if (isBetweenGames()) nextGame();
      else openSetup();
    });
  }

  /** The next game of the match, with the colours swapped */
  function nextGame(): void {
    holdResult();
    pendingResult = null;
    pressId = null;
    dismissPrompt();
    earlier = [...earlier!, resultNow()];
    game = new FourDropGame();
    color = -color as Color;
    viewPly = 0;
    save();
    render();
    think();
  }

  function openSetup(): void {
    thinker.stop();
    holdResult();
    pendingResult = null;
    pressId = null;
    dismissPrompt();
    closeSetup?.();
    ctx.clearState();
    game = new FourDropGame();
    started = false;
    earlier = null;
    viewPly = 0;
    render();

    closeSetup = openSetupCard(root, {
      label: t('New Four Drop game'),
      levels: LEVELS.map((l) => ({ name: t(l.name), description: t(l.description) })),
      level,
      sides: [
        { id: 'yellow', label: t('Yellow'), iconHtml: `${discHtml(YELLOW)}<span class="fd-first" aria-hidden="true">${t('1st')}</span>` },
        { id: 'purple', label: t('Purple'), iconHtml: discHtml(PURPLE) },
        { id: 'random', label: t('Random'), iconHtml: discHtml(YELLOW) + discHtml(PURPLE) },
      ],
      side,
      matchLength: lastMatchLength,
      audio: ctx.audio,
      onLevel: (n) => ctx.onScoreUpdate(n),
      onStart: (n, s, length) => {
        level = n;
        lastMatchLength = length;
        earlier = length === 3 ? [] : null;
        side = s as Side;
        startGame();
      },
    });
  }

  function startGame(): void {
    closeSetup = null;
    const yellow = side === 'random' ? Math.random() < 0.5 : side === 'yellow';
    color = yellow ? YELLOW : PURPLE;
    started = true;
    save();
    render();
    think();
  }

  function requestNewGame(): void {
    if (closeSetup || (closePrompt && !game.outcome)) return;
    const playerHasMoved = game.history.length > (color === YELLOW ? 0 : 1);
    const isMatchOn = isBetweenGames() || (!game.outcome && !!earlier?.length);
    if (!isMatchOn && (game.outcome || !playerHasMoved)) {
      openSetup();
      return;
    }
    pressId = null;
    holdResult();
    pendingResult = null;
    dismissPrompt();
    closePrompt = openConfirm(root, {
      title: t('Start a new game?'),
      message: t(earlier ? 'The match you are playing now will be lost.' : 'The game you are playing now will be lost.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('New Game'),
      onCancel: () => {
        closePrompt = null;
        ctx.audio.playClick();
        if (isBetweenGames()) openResult(false);
      },
      onConfirm: () => {
        closePrompt = null;
        ctx.audio.playClick();
        openSetup();
      },
    });
  }

  // =========================================================================
  // Input
  // =========================================================================
  function columnAt(e: PointerEvent): number {
    const box = boardEl.getBoundingClientRect();
    const isInside = e.clientX >= box.left && e.clientX < box.right && e.clientY >= box.top && e.clientY < box.bottom;
    return isInside ? Math.floor(((e.clientX - box.left) / box.width) * COLS) : -1;
  }

  boardEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pressId !== null) return;
    e.preventDefault(); // no focus, so the arrow keys keep stepping through the moves
    (document.activeElement as HTMLElement | null)?.blur();
    if (returnToGame() || !canMove()) return;
    pressId = e.pointerId;
    boardEl.setPointerCapture(e.pointerId);
    aim(columnAt(e));
  });
  boardEl.addEventListener('pointermove', (e) => {
    // A finger only aims while it is pressing
    if (pressId === null ? e.pointerType !== 'touch' : pressId === e.pointerId) aim(columnAt(e));
  });
  boardEl.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pressId) return;
    pressId = null;
    const col = columnAt(e);
    if (e.pointerType === 'touch') aim(-1);
    if (canMove() && col >= 0) playColumn(col);
  });
  const endPress = (): void => {
    pressId = null;
    aim(-1);
  };
  boardEl.addEventListener('pointercancel', endPress);
  boardEl.addEventListener('pointerleave', endPress);

  boardEl.addEventListener('keydown', (e) => {
    // A held Enter would drop a disc on every turn
    if (e.repeat && e.key === 'Enter') e.preventDefault();
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const from = columnEls.indexOf(e.target as HTMLButtonElement);
    if (step && from >= 0) columnEls[Math.max(0, Math.min(COLS - 1, from + step))].focus();
  });

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || shellPaused || closePrompt || !started) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // The header's game list uses the arrow keys itself
    if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
    if (/^[1-7]$/.test(e.key)) {
      if (!e.repeat) chooseColumnToDrop(Number(e.key) - 1);
      return;
    }
    if (boardEl.contains(e.target as Node)) return;
    if (e.key === 'ArrowLeft') showPly(viewPly - 1);
    else if (e.key === 'ArrowRight') showPly(viewPly + 1);
  }
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // Start: carry on with a saved game, or choose a new one
  // =========================================================================
  const saved = restoreGame(ctx.loadState<unknown>(null));
  if (saved) {
    ({ game, level, color, earlier } = saved);
    lastMatchLength = earlier ? 3 : 1;
    side = color === YELLOW ? 'yellow' : 'purple';
    started = true;
    viewPly = game.history.length;
    ctx.onScoreUpdate(level);
    render();
    if (isBetweenGames()) openResult(false);
    think();
  } else {
    openSetup();
  }

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      endPress();
      thinker.stop();
      holdResult();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      renderGhost();
      think();
      scheduleResult();
    },
    restart() {
      if (!destroyed) requestNewGame();
    },
    onEscape() {
      if (!closePrompt) return false;
      dismissPrompt();
      return true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      thinker.stop();
      holdResult();
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}
