import { createBoardPanel } from '../../core/board/panel';
import { openOverlay, openSetupCard } from '../../core/board/setup';
import { createThinker } from '../../core/board/thinker';
import { openConfirm } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { LEVELS, chooseMove } from './ai';
import { ReversiGame, restoreGame, type SavedReversi } from './game';
import { BLACK, SQUARES, WHITE, countDiscs, squareFrom, squareName, type Color } from './rules';
import './style.css';
import type { ThinkRequest } from './worker';

type Side = 'black' | 'white' | 'random';

const colorName = (color: number): string => (color === BLACK ? 'black' : 'white');
const discHtml = (color: Color): string => `<span class="rv-disc is-${colorName(color)}"></span>`;

export function createGame(ctx: GameContext): GameInstance {
  let destroyed = false;
  let shellPaused = false;

  let game = new ReversiGame();
  let level = 1;
  let color: Color = BLACK;
  let side: Side = 'black';
  let started = false;

  /** Position shown on the board; follows the game unless the player steps back */
  let viewPly = 0;
  let cursor = squareFrom('d3');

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
    boardLabel: 'Reversi board',
    onShowPly: (ply) => {
      if (started && !shellPaused) showPly(ply);
    },
    onNewGame: () => {
      if (started && !shellPaused) requestNewGame();
    },
  });
  const { root, boardEl, topEl, bottomEl } = panel;
  root.classList.add('rv-root');
  ctx.container.appendChild(root);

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
    btn.addEventListener('click', () => chooseSquare(sq));
    btn.addEventListener('focus', () => setCursor(sq));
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
  // Rendering
  // =========================================================================
  const isLive = (): boolean => viewPly === game.history.length;
  const isPlayersTurn = (): boolean => started && game.outcome === null && game.turn === color;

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
          (board[sq] ? `, ${colorName(board[sq])}` : ', empty') +
          (isLegal ? ', legal move' : '') +
          (sq === lastSq ? ', last move' : '')
      );
    }
  }

  function renderSide(node: HTMLElement, who: Color): void {
    const discs = countDiscs(game.boardAt(viewPly))[colorName(who) as 'black' | 'white'];
    const name = who === color ? 'You' : `Computer · ${LEVELS[level - 1].name}`;
    node.innerHTML = `${discHtml(who)}<span class="bd-side-name">${name}</span>
      <span class="rv-count" aria-label="${discs} discs">${discs}</span>`;
  }

  function statusText(): string {
    if (!started) return 'Choose a level to begin';
    if (!isLive()) return `Looking back: move ${viewPly} of ${game.history.length}`;
    if (game.outcome !== null) {
      if (game.outcome === 0) return 'Draw';
      return game.outcome === color ? 'You win!' : 'The computer wins';
    }
    const passed = game.history.at(-1)?.sq === 0;
    if (game.turn === color) return passed ? 'Computer has to pass. Go again' : 'Your move';
    return passed ? 'No legal move: you pass' : 'Computer is thinking…';
  }

  function render(flip = false): void {
    renderBoard(flip);
    renderSide(topEl, -color as Color);
    renderSide(bottomEl, color);
    panel.setStatus(statusText(), started && !isLive());
    panel.setMoves(game.history.map((p) => p.label), viewPly);
  }

  // =========================================================================
  // Playing
  // =========================================================================
  function save(): void {
    const data: SavedReversi = { v: 1, level, color, moves: game.moves() };
    ctx.saveState(data);
  }

  function playMove(name: string): void {
    const wasLive = isLive();
    if (!game.play(name)) return;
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

  function chooseSquare(sq: number): void {
    if (!started || shellPaused || closePrompt || game.outcome !== null) return;
    // Pressing the board while looking back returns to the game
    if (!isLive()) showPly(game.history.length);
    else if (game.turn === color) playMove(squareName(sq));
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
    const isBest = won && ctx.submitScore(level);
    if (won) ctx.audio.playWin();
    else ctx.audio.playFail();

    const { black, white } = countDiscs(game.position.board);
    const [mine, theirs] = color === BLACK ? [black, white] : [white, black];
    const title = won ? 'You win!' : game.outcome === 0 ? 'Draw' : 'The computer wins';
    const opponent = `level ${level}, ${LEVELS[level - 1].name}`;
    const text = won
      ? `You beat ${opponent}, by ${mine} discs to ${theirs}.`
      : game.outcome === 0
        ? `You and ${opponent}, have ${mine} discs each.`
        : `${opponent[0].toUpperCase()}${opponent.slice(1)}, won by ${theirs} discs to ${mine}.`;
    const early = game.position.empties > 0 ? ' Neither side could move any more.' : '';
    const overlay = openOverlay(root, `<div class="arcade-modal" role="dialog" aria-label="${title}">
      ${isBest ? '<span class="arcade-badge-best">New highest level</span>' : ''}
      <h2>${title}</h2><p>${text}${early}</p>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="review">Review Game</button>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="new">New Game</button>
      </div></div>`);
    overlay.classList.add('is-result');
    closePrompt = () => overlay.remove();
    overlay.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (!act) return;
      ctx.audio.playClick();
      dismissPrompt();
      if (act === 'new') openSetup();
    });
  }

  function openSetup(): void {
    thinker.stop();
    dismissPrompt();
    closeSetup?.();
    ctx.clearState();
    game = new ReversiGame();
    started = false;
    viewPly = 0;
    render();

    closeSetup = openSetupCard(root, {
      label: 'New Reversi game',
      levels: LEVELS,
      level,
      sides: [
        { id: 'black', label: 'Black', iconHtml: discHtml(BLACK) },
        { id: 'white', label: 'White', iconHtml: discHtml(WHITE) },
        { id: 'random', label: 'Random', iconHtml: discHtml(BLACK) + discHtml(WHITE) },
      ],
      side,
      audio: ctx.audio,
      onLevel: (n) => ctx.onScoreUpdate(n),
      onStart: (n, s) => {
        closeSetup = null;
        level = n;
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
    if (game.outcome !== null || !game.history.some((p) => p.sq && p.color === color)) {
      openSetup();
      return;
    }
    const answer = (startNew: boolean) => (): void => {
      closePrompt = null;
      ctx.audio.playClick();
      if (startNew) openSetup();
    };
    closePrompt = openConfirm(root, {
      title: 'Start a new game?',
      message: 'The game you are playing now will be lost.',
      cancelLabel: 'Keep Playing',
      confirmLabel: 'New Game',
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
    ({ game, level, color } = saved);
    side = color === BLACK ? 'black' : 'white';
    started = true;
    viewPly = game.history.length;
    ctx.onScoreUpdate(level);
    render();
    think();
  } else {
    openSetup();
  }

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      thinker.stop();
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
