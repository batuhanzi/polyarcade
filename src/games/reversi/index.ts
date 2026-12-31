import { createBoardPanel } from '../../core/board/panel';
import { matchSummary, scoreMatch, type GameResult, type Match } from '../../core/board/match';
import { openOverlay, openSetupCard, type MatchLength } from '../../core/board/setup';
import { createThinker } from '../../core/board/thinker';
import { openConfirm } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { LEVELS, chooseMove } from './ai';
import { ReversiGame, restoreGame, type SavedReversi } from './game';
import { BLACK, SQUARES, WHITE, countDiscs, squareFrom, squareName, type Color } from './rules';
import './style.css';
import type { ThinkRequest } from './worker';
import { t } from './tr';

type Side = 'black' | 'white' | 'random';

const colorName = (color: number): 'black' | 'white' => (color === BLACK ? 'black' : 'white');
const discHtml = (color: Color): string => `<span class="rv-disc is-${colorName(color)}"></span>`;

/** Kept while the page is open, so the next New Game card starts with it */
let lastMatchLength: MatchLength = 1;

export function createGame(ctx: GameContext): GameInstance {
  let destroyed = false;
  let shellPaused = false;

  let game = new ReversiGame();
  let level = 1;
  let color: Color = BLACK;
  let side: Side = 'black';
  let started = false;
  /** Results of the match's earlier games; null when this is a single game */
  let earlier: GameResult[] | null = null;

  /** Position shown on the board; follows the game unless the player steps back */
  let viewPly = 0;
  let cursor = squareFrom('d3');
  /** Square under the mouse, the keyboard focus or the first tap; 0 = none */
  let aimed = 0;
  /** `aimed` was tapped, so tapping it again plays it */
  let isTapped = false;
  let isFinger = false;

  const thinker = createThinker<ThinkRequest, string | null>({
    createWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    fallback: (r) => chooseMove(r.moves, r.level, Math.random, 300),
    // Leaves time to read that the player had to pass
    get minMs() {
      return game.history.at(-1)?.sq === 0 ? 2200 : 750;
    },
  });

  /** Closes the open prompt (setup excluded: a game has to be chosen there) */
  let closePrompt: (() => void) | null = null;
  let closeSetup: (() => void) | null = null;

  // =========================================================================
  // DOM
  // =========================================================================
  const panel = createBoardPanel({
    boardLabel: t('Reversi board'),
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
  root.classList.add('rv-root');
  ctx.container.appendChild(root);
  const newGameBtn = root.querySelector<HTMLElement>('[data-nav="new"]')!;

  const squareEls = new Map<number, HTMLButtonElement>();
  for (const sq of SQUARES) {
    const name = squareName(sq);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rv-sq';
    btn.dataset.sq = name;
    btn.innerHTML =
      (name[1] === '8' ? `<span class="rv-file">${name[0]}</span>` : '') +
      (name[0] === 'a' ? `<span class="rv-rank">${name[1]}</span>` : '') +
      '<span class="rv-disc"></span>';
    btn.addEventListener('click', (e) => chooseSquare(sq, isFinger && e.detail > 0));
    btn.addEventListener('focus', () => {
      setCursor(sq);
      // Focus from a press is not aiming: a finger's first tap has to stay the first
      if (btn.matches(':focus-visible')) aim(sq);
    });
    btn.addEventListener('blur', () => aim(0));
    squareEls.set(sq, btn);
    boardEl.appendChild(btn);
  }
  setCursor(cursor);

  /** The one square Tab reaches; the arrow keys move it */
  function setCursor(sq: number): void {
    cursor = sq;
    for (const [s, btn] of squareEls) btn.tabIndex = s === sq ? 0 : -1;
  }

  // =========================================================================
  // Best of three
  // =========================================================================
  /** The finished game from the player's side */
  const resultNow = (): GameResult => Math.sign(game.outcome! * color) as GameResult;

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
  const isPlayersTurn = (): boolean => started && game.outcome === null && game.turn === color;
  const canMove = (): boolean => isLive() && isPlayersTurn() && !shellPaused && !closePrompt;

  /** `flip` turns over the discs that the shown move captured. */
  function renderBoard(flip: boolean): void {
    const board = game.boardAt(viewPly);
    // A pass leaves the move before it marked
    const last = [viewPly, viewPly - 1].find((n) => n > 0 && game.history[n - 1].sq) ?? 0;
    const lastSq = last ? game.history[last - 1].sq : 0;
    const flipped = flip && last ? game.flippedBy(last) : [];
    const legal = isLive() && isPlayersTurn() ? game.legalMoves() : [];

    for (const btn of squareEls.values()) btn.lastElementChild!.className = 'rv-disc';
    if (flip) void boardEl.offsetWidth; // lets a disc that flipped last time flip again

    for (const [sq, btn] of squareEls) {
      const disc = btn.lastElementChild as HTMLElement;
      const isLegal = legal.includes(sq);
      if (board[sq]) disc.classList.add(`is-${colorName(board[sq])}`);
      disc.classList.toggle('is-placed', flip && sq === lastSq);
      if (flipped.includes(sq)) {
        const [dx, dy] = [(sq % 10) - (lastSq % 10), Math.floor(sq / 10) - Math.floor(lastSq / 10)];
        disc.style.setProperty('--rv-steps', String(Math.max(Math.abs(dx), Math.abs(dy))));
        disc.classList.add('is-flipped');
      }
      btn.classList.toggle('is-last', sq === lastSq);
      btn.classList.toggle('is-legal', isLegal);
      btn.setAttribute(
        'aria-label',
        squareName(sq) +
          `, ${t(board[sq] ? colorName(board[sq]) : 'empty')}` +
          (isLegal ? `, ${t('legal move')}` : '') +
          (sq === lastSq ? `, ${t('last move')}` : '')
      );
    }
  }

  /** Shows the disc that would land on the aimed square, and marks the discs it would turn. */
  function renderPreview(): void {
    for (const btn of squareEls.values()) {
      btn.classList.remove('is-aimed');
      btn.lastElementChild!.classList.remove('is-turning');
    }
    const flips = aimed && canMove() ? game.wouldFlip(aimed) : [];
    if (flips.length === 0) return;
    squareEls.get(aimed)!.classList.add('is-aimed');
    for (const sq of flips) squareEls.get(sq)!.lastElementChild!.classList.add('is-turning');
  }

  function aim(sq: number, byTap = false): void {
    if (sq === aimed && byTap === isTapped) return;
    const isStatusNew = byTap !== isTapped;
    aimed = sq;
    isTapped = byTap;
    renderPreview();
    if (isStatusNew) panel.setStatus(statusText(), started && !isLive());
  }

  function renderSide(node: HTMLElement, who: Color): void {
    const discs = countDiscs(game.boardAt(viewPly))[colorName(who)];
    const name = who === color ? t('You') : t('Computer · {level}', { level: t(LEVELS[level - 1].name) });
    node.innerHTML = `${discHtml(who)}<span class="bd-side-name">${name}</span>${winsHtml(who === color)}
      <span class="rv-count" aria-label="${t('{n} discs', { n: discs })}">${discs}</span>`;
  }

  function statusText(): string {
    if (!started) return t('Choose a level to begin');
    if (!isLive()) return t('Looking back: move {n} of {total}', { n: viewPly, total: game.history.length });
    if (game.outcome !== null) {
      if (game.outcome === 0) return t('Draw');
      return game.outcome === color ? t('You win!') : t('The computer wins');
    }
    const passed = game.history.at(-1)?.sq === 0;
    if (isTapped && canMove()) return t('Tap again to place your disc');
    if (game.turn === color) return passed ? t('Computer has to pass. Go again') : t('Your move');
    return passed ? t('No legal move: you pass') : t('Computer is thinking…');
  }

  function render(flip = false): void {
    renderBoard(flip);
    renderPreview();
    boardEl.classList.toggle('is-white', color === WHITE);
    renderSide(topEl, -color as Color);
    renderSide(bottomEl, color);
    panel.setStatus(statusText(), started && !isLive());
    newGameBtn.textContent = isBetweenGames() ? t('Next Game') : t('New Game');
    panel.setMoves(game.history.map((p) => p.label), viewPly);
  }

  // =========================================================================
  // Playing
  // =========================================================================
  function save(): void {
    const data: SavedReversi = { v: 1, level, color, moves: game.moves() };
    if (earlier) data.match = earlier;
    ctx.saveState(data);
  }

  function playMove(name: string): void {
    const wasLive = isLive();
    if (!game.play(name)) return;
    if (isTapped) aim(0);
    save();
    if (wasLive) viewPly = game.history.length;
    render(wasLive);

    if (game.outcome !== null) {
      finish();
      return;
    }
    if (game.history.at(-1)!.sq === 0) ctx.audio.playPulse(0.8);
    else ctx.audio.playClick();
    think();
  }

  function think(): void {
    thinker.stop();
    if (destroyed || shellPaused || !started || game.outcome !== null || game.turn === color) return;
    thinker.ask({ moves: game.moves(), level }, (name) => {
      if (name) playMove(name);
    });
  }

  function chooseSquare(sq: number, byTouch = false): void {
    if (!started || shellPaused || closePrompt || game.outcome !== null) return;
    // Pressing the board while looking back returns to the game
    if (!isLive()) showPly(game.history.length);
    else if (game.turn === color) {
      // A finger has no hover: the first tap shows what turns, the second plays
      if (byTouch && !(isTapped && aimed === sq)) {
        const isLegal = game.legalMoves().includes(sq);
        if (isLegal) ctx.audio.playClick();
        aim(isLegal ? sq : 0, isLegal);
        return;
      }
      playMove(squareName(sq));
    }
  }

  function showPly(ply: number): void {
    const next = Math.max(0, Math.min(game.history.length, ply));
    if (next === viewPly) return;
    const forward = next === viewPly + 1 && game.history[viewPly].sq !== 0;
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
    const won = game.outcome === color;
    const match = matchNow();
    // In a match only winning the match counts
    const isBest = (match ? match.over && match.leader === 1 : won) && ctx.submitScore(level);
    if (won) ctx.audio.playWin();
    else ctx.audio.playFail();
    openResult(isBest, true);
  }

  /** `isDelayed` leaves time to see the last move */
  function openResult(isBest: boolean, isDelayed = false): void {
    const won = game.outcome === color;
    const match = matchNow();
    const { black, white } = countDiscs(game.position.board);
    const [mine, theirs] = color === BLACK ? [black, white] : [white, black];
    const summary = match && matchSummary(match, resultNow());
    const title = summary?.title ?? (won ? t('You win!') : game.outcome === 0 ? t('Draw') : t('The computer wins'));
    const result = { n: level, name: t(LEVELS[level - 1].name), mine, theirs };
    const text = won
      ? t('You beat level {n}, {name}, by {mine} discs to {theirs}.', result)
      : game.outcome === 0
        ? t('You and level {n}, {name}, have {mine} discs each.', result)
        : t('Level {n}, {name}, won by {theirs} discs to {mine}.', result);
    const early = game.position.empties > 0 ? ` ${t('Neither side could move any more.')}` : '';
    const overlay = openOverlay(root, `<div class="arcade-modal" role="dialog" aria-label="${title}">
      ${isBest ? `<span class="arcade-badge-best">${t('New highest level')}</span>` : ''}
      <h2>${title}</h2><p>${text}${early}</p>${summary ? `<p>${summary.text}</p>` : ''}
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="review">${t('Review Game')}</button>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="new">${isBetweenGames() ? t('Next Game') : t('New Game')}</button>
      </div></div>`);
    overlay.classList.toggle('is-result', isDelayed);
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
    dismissPrompt();
    earlier = [...earlier!, resultNow()];
    game = new ReversiGame();
    color = -color as Color;
    viewPly = 0;
    save();
    render();
    think();
  }

  function openSetup(): void {
    thinker.stop();
    dismissPrompt();
    closeSetup?.();
    ctx.clearState();
    game = new ReversiGame();
    started = false;
    earlier = null;
    viewPly = 0;
    render();

    closeSetup = openSetupCard(root, {
      label: t('New Reversi game'),
      levels: LEVELS.map((l) => ({ name: t(l.name), description: t(l.description) })),
      level,
      sides: [
        { id: 'black', label: t('Black'), iconHtml: discHtml(BLACK) },
        { id: 'white', label: t('White'), iconHtml: discHtml(WHITE) },
        { id: 'random', label: t('Random'), iconHtml: discHtml(BLACK) + discHtml(WHITE) },
      ],
      side,
      matchLength: lastMatchLength,
      audio: ctx.audio,
      onLevel: (n) => ctx.onScoreUpdate(n),
      onStart: (n, s, length) => {
        closeSetup = null;
        level = n;
        lastMatchLength = length;
        earlier = length === 3 ? [] : null;
        side = s as Side;
        color = (side === 'random' ? Math.random() < 0.5 : side === 'black') ? BLACK : WHITE;
        started = true;
        save();
        render();
        think();
      },
    });
  }

  function requestNewGame(): void {
    if (closeSetup || (closePrompt && game.outcome === null)) return;
    const isMatchOn = isBetweenGames() || (game.outcome === null && !!earlier?.length);
    if (!isMatchOn && (game.outcome !== null || !game.history.some((p) => p.sq && p.color === color))) {
      openSetup();
      return;
    }
    const answer = (startNew: boolean) => (): void => {
      closePrompt = null;
      ctx.audio.playClick();
      if (startNew) openSetup();
      else if (isBetweenGames()) openResult(false);
    };
    dismissPrompt();
    closePrompt = openConfirm(root, {
      title: t('Start a new game?'),
      message: t(earlier ? 'The match you are playing now will be lost.' : 'The game you are playing now will be lost.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('New Game'),
      onCancel: answer(false),
      onConfirm: answer(true),
    });
  }

  // =========================================================================
  // Input
  // =========================================================================
  boardEl.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // no focus, so the arrow keys keep stepping through the moves
    (document.activeElement as HTMLElement | null)?.blur();
    isFinger = e.pointerType === 'touch';
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    aim(squareFrom((e.target as Element).closest<HTMLElement>('.rv-sq')?.dataset.sq ?? ''));
  });
  boardEl.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') aim(0);
  });
  // Pressing anywhere else takes a tapped square back
  root.addEventListener('pointerdown', (e) => {
    if (!boardEl.contains(e.target as Node)) aim(0);
  });

  boardEl.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key];
    if (step) squareEls.get(cursor + step)?.focus();
  });

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || shellPaused || closePrompt || !started) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (boardEl.contains(e.target as Node)) return;
    // The header's game list uses the arrow keys itself
    if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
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
    side = color === BLACK ? 'black' : 'white';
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
      thinker.stop();
      aim(0);
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      think();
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
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}
