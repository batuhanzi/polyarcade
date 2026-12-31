import { createBoardPanel } from '../../core/board/panel';
import { openOverlay, openSetupCard } from '../../core/board/setup';
import { createThinker } from '../../core/board/thinker';
import { openConfirm, type ConfirmOptions } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { LEVELS, chooseMove } from './ai';
import { ChessGame, restoreGame, type EndReason, type SavedChess } from './game';
import { pieceName, pieceSvg } from './pieces';
import { recordNote, restoreRecord } from './record';
import { t, type Text } from './tr';
import {
  BISHOP,
  BLACK,
  KING,
  KNIGHT,
  QUEEN,
  ROOK,
  WHITE,
  movePromotion,
  moveFrom,
  moveTo,
  squareName,
  type Color,
} from './rules';
import './style.css';
import type { ThinkRequest } from './worker';

type Side = 'white' | 'black' | 'random';

const DRAG_START_PX = 5;
const PIECE_POINTS = [0, 1, 3, 3, 5, 9, 0];

const icon = (path: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const TAKE_BACK_ICON = icon('M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3');
const RESIGN_ICON = icon('M6 21V4h12l-3 4 3 4H6');

const DRAW_TEXT: Record<Exclude<EndReason, 'checkmate' | 'resign'>, Text> = {
  stalemate: 'Stalemate: there is no legal move left.',
  material: 'Neither side has enough pieces left to give checkmate.',
  repetition: 'The same position came up three times.',
  fifty: 'Fifty moves passed without a capture or a pawn move.',
};

export function createGame(ctx: GameContext): GameInstance {
  let destroyed = false;
  let shellPaused = false;

  let game = new ChessGame();
  let level = 1;
  let color: Color = WHITE;
  let side: Side = 'white';
  let started = false;
  /** A move was taken back: the result no longer counts */
  let practice = false;
  const stored = ctx.loadState<unknown>(null);
  const record = restoreRecord(stored);

  /** Position shown on the board; follows the game unless the player steps back */
  let viewPly = 0;
  let selected = -1;
  let cursor = -1;
  let drag: { from: number; id: number; x: number; y: number; el: HTMLElement | null; moved: boolean; wasSelected: boolean } | null = null;

  const thinker = createThinker<ThinkRequest, string | null>({
    createWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
    fallback: (r) => chooseMove(r.moves, r.level, Math.random, 300),
    minMs: 450,
  });

  /** Closes the open prompt (setup excluded: a game has to be chosen there) */
  let closePrompt: (() => void) | null = null;
  let closeSetup: (() => void) | null = null;

  // =========================================================================
  // DOM
  // =========================================================================
  const panel = createBoardPanel({
    boardLabel: t('Chess board'),
    onShowPly: (ply) => {
      if (started && !shellPaused) showPly(ply);
    },
    onNewGame: () => {
      if (started && !shellPaused) requestNewGame();
    },
    actions: [
      { id: 'take-back', label: t('Take Back'), iconHtml: TAKE_BACK_ICON, onPress: requestTakeBack },
      { id: 'resign', label: t('Resign'), iconHtml: RESIGN_ICON, onPress: requestResign },
    ],
  });
  const { root, boardEl, topEl, bottomEl } = panel;
  root.classList.add('ch-root');
  ctx.container.appendChild(root);

  const squareEls = new Map<number, HTMLButtonElement>();
  const pieceEls = new Map<number, HTMLElement>();
  const pieceLayer = document.createElement('div');
  pieceLayer.className = 'ch-pieces';

  const columnOf = (sq: number): number => (color === WHITE ? sq & 7 : 7 - (sq & 7));
  const rowOf = (sq: number): number => (color === WHITE ? 7 - (sq >> 4) : sq >> 4);
  const squareAtCell = (col: number, row: number): number =>
    color === WHITE ? (7 - row) * 16 + col : row * 16 + (7 - col);

  function buildBoard(): void {
    squareEls.clear();
    boardEl.replaceChildren();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = squareAtCell(col, row);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ch-sq ${(col + row) % 2 ? 'is-dark' : 'is-light'}`;
        btn.dataset.sq = squareName(sq);
        if (row === 7) btn.insertAdjacentHTML('beforeend', `<span class="ch-file">${squareName(sq)[0]}</span>`);
        if (col === 0) btn.insertAdjacentHTML('beforeend', `<span class="ch-rank">${squareName(sq)[1]}</span>`);
        // Pointer presses are handled on the board; this is Enter, Space or a screen reader
        btn.addEventListener('click', (e) => {
          if (e.detail === 0) chooseSquare(sq);
        });
        btn.addEventListener('focus', () => setCursor(sq));
        squareEls.set(sq, btn);
        boardEl.appendChild(btn);
      }
    }
    boardEl.appendChild(pieceLayer);
    setCursor(squareAtCell(4, 6));
  }

  /** The one square Tab reaches; the arrow keys move it */
  function setCursor(sq: number): void {
    cursor = sq;
    for (const [s, btn] of squareEls) btn.tabIndex = s === sq ? 0 : -1;
  }

  // =========================================================================
  // Rendering
  // =========================================================================
  const isLive = (): boolean => viewPly === game.history.length;
  const canMove = (): boolean =>
    started && !shellPaused && !closePrompt && isLive() && !game.outcome && game.turn === color;

  const targetsOf = (sq: number): number[] =>
    game.legalMoves().filter((m) => moveFrom(m) === sq).map(moveTo);

  function placePiece(node: HTMLElement, sq: number): void {
    node.style.left = `${columnOf(sq) * 12.5}%`;
    node.style.top = `${rowOf(sq) * 12.5}%`;
  }

  function renderBoard(): void {
    const board = game.boardAt(viewPly);
    const last = viewPly > 0 ? game.history[viewPly - 1] : null;
    const turn: Color = viewPly % 2 === 0 ? WHITE : BLACK;
    const targets = selected >= 0 ? targetsOf(selected) : [];

    pieceEls.clear();
    pieceLayer.replaceChildren();
    for (const [sq, btn] of squareEls) {
      const piece = board[sq];
      if (piece !== 0) {
        const node = document.createElement('div');
        node.className = 'ch-piece';
        node.innerHTML = pieceSvg(piece);
        placePiece(node, sq);
        pieceEls.set(sq, node);
        pieceLayer.appendChild(node);
      }
      const isTarget = targets.includes(sq);
      btn.classList.toggle('is-last', last !== null && (sq === last.from || sq === last.to));
      btn.classList.toggle('is-selected', sq === selected);
      btn.classList.toggle('is-target', isTarget);
      btn.classList.toggle('is-taken', isTarget && piece !== 0);
      btn.classList.toggle('is-check', last !== null && last.isCheck && piece === turn * KING);
      btn.setAttribute(
        'aria-label',
        squareName(sq) + (piece ? `, ${pieceName(piece)}` : '') + (isTarget ? `, ${t('legal move')}` : '')
      );
    }
  }

  /** Slides the piece that just moved from its old square. */
  function animateMove(ply: number): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const slide = (from: number, to: number): void => {
      const dx = (columnOf(from) - columnOf(to)) * 100;
      const dy = (rowOf(from) - rowOf(to)) * 100;
      pieceEls
        .get(to)
        ?.animate([{ transform: `translate(${dx}%, ${dy}%)` }, { transform: 'none' }], {
          duration: 170,
          easing: 'ease-out',
        });
    };
    const { from, to, san } = game.history[ply - 1];
    slide(from, to);
    if (san.startsWith('O-O-O')) slide(to - 2, to + 1);
    else if (san.startsWith('O-O')) slide(to + 1, to - 1);
  }

  function renderSide(node: HTMLElement, who: Color): void {
    const taken = game.history
      .slice(0, viewPly)
      .map((m) => m.captured)
      .filter((p) => p * who < 0)
      .sort((a, b) => Math.abs(b) - Math.abs(a));
    let lead = 0;
    for (const piece of game.boardAt(viewPly)) {
      lead += Math.sign(piece) * who * PIECE_POINTS[Math.abs(piece)];
    }
    const name = who === color ? (practice ? t('You · Practice game') : t('You')) : t('Computer · {level}', { level: t(LEVELS[level - 1].name) });
    node.innerHTML = `<span class="ch-side-dot ${who === WHITE ? 'is-white' : 'is-black'}"></span>
      <span class="bd-side-name">${name}</span>
      <span class="ch-taken">${taken.map(pieceSvg).join('')}${lead > 0 ? `<b>+${lead}</b>` : ''}</span>`;
  }

  function statusText(): string {
    if (!started) return t('Choose a level to begin');
    if (!isLive()) return t('Looking back: move {n} of {total}', { n: viewPly, total: game.history.length });
    const { outcome } = game;
    if (outcome) {
      if (outcome.winner === null) return t('Draw');
      if (outcome.reason === 'resign') return t('You resigned. The computer wins');
      return outcome.winner === color ? t('Checkmate. You win!') : t('Checkmate. The computer wins');
    }
    if (game.turn !== color) return t('Computer is thinking…');
    return game.history.at(-1)?.isCheck ? t('You are in check') : t('Your move');
  }

  function renderPanel(): void {
    renderSide(topEl, -color as Color);
    renderSide(bottomEl, color);
    panel.setStatus(statusText(), started && !isLive());
    panel.setMoves(game.history.map((m) => m.san), viewPly);
    const hasMoved = started && game.movesBy(color) > 0;
    panel.setActionEnabled('take-back', hasMoved);
    panel.setActionEnabled('resign', hasMoved && !game.outcome);
  }

  function render(): void {
    renderBoard();
    renderPanel();
  }

  // =========================================================================
  // Playing
  // =========================================================================
  function save(): void {
    const data: SavedChess = { v: 1, level, color, moves: game.history.map((m) => m.uci) };
    if (game.outcome?.reason === 'resign') data.resigned = true;
    if (practice) data.practice = true;
    ctx.saveState({ ...data, record });
  }

  function playMove(uci: string, slide: boolean): void {
    const wasLive = isLive();
    const move = game.play(uci);
    if (!move) return;
    selected = -1;
    save();
    if (wasLive) viewPly = game.history.length;
    render();
    if (wasLive && slide) animateMove(viewPly);

    if (game.outcome) {
      finish();
      return;
    }
    if (move.isCheck) ctx.audio.playPulse(1.6);
    else if (move.captured) ctx.audio.playBounce(1);
    else ctx.audio.playClick();
    think();
  }

  function think(): void {
    thinker.stop();
    if (destroyed || shellPaused || !started || game.outcome || game.turn === color) return;
    thinker.ask({ moves: game.history.map((m) => m.uci), level }, (uci) => {
      if (uci) playMove(uci, true);
    });
  }

  function tryMove(from: number, to: number, slide: boolean): boolean {
    const options = game.legalMoves().filter((m) => moveFrom(m) === from && moveTo(m) === to);
    if (options.length === 0) return false;
    const uci = squareName(from) + squareName(to);
    if (movePromotion(options[0])) openPromotion(uci);
    else playMove(uci, slide);
    return true;
  }

  /** One press on a square: select a piece, move the selected one, or clear the selection. */
  function chooseSquare(sq: number): void {
    if (!canMove()) return;
    if (selected >= 0 && tryMove(selected, sq, true)) return;
    const own = game.position.board[sq] * color > 0;
    selected = own && sq !== selected ? sq : -1;
    render();
  }

  function showPly(ply: number): void {
    const next = Math.max(0, Math.min(game.history.length, ply));
    if (next === viewPly) return;
    const forward = next === viewPly + 1;
    cancelDrag();
    viewPly = next;
    selected = -1;
    render();
    if (forward) animateMove(next);
  }

  // =========================================================================
  // Prompts
  // =========================================================================
  function dismissPrompt(): void {
    closePrompt?.();
    closePrompt = null;
  }

  function openPromotion(uci: string): void {
    const overlay = openOverlay(root, `<div class="arcade-modal" role="dialog" aria-label="${t('Promote pawn')}">
      <h2>${t('Promote your pawn')}</h2>
      <div class="ch-promote">${[QUEEN, ROOK, BISHOP, KNIGHT]
        .map(
          (type) =>
            `<button type="button" class="arcade-btn" data-promote="${' pnbrqk'[type]}" aria-label="${pieceName(type * color)}">${pieceSvg(type * color)}</button>`
        )
        .join('')}</div>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="cancel">${t('Cancel')}</button>
      </div></div>`);
    closePrompt = () => overlay.remove();
    overlay.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('button');
      if (!btn) return;
      dismissPrompt();
      // The pawn has not moved and stays selected, so another move is one press away
      if (btn.dataset.act === 'cancel') ctx.audio.playClick();
      else playMove(uci + btn.dataset.promote, true);
    });
  }

  function finish(): void {
    dismissPrompt(); // the computer can end the game while the restart question is open
    const outcome = game.outcome!;
    const won = outcome.winner === color;
    if (!practice) {
      record[level - 1][won ? 0 : outcome.winner === null ? 1 : 2]++;
      save();
    }
    const isBest = won && !practice && ctx.submitScore(level);
    if (won) ctx.audio.playWin();
    else ctx.audio.playFail();

    const title = won ? t('You win!') : outcome.winner === null ? t('Draw') : t('The computer wins');
    const opponent = { n: level, name: t(LEVELS[level - 1].name) };
    const text =
      outcome.reason === 'checkmate'
        ? won
          ? t('Checkmate. You beat level {n}, {name}.', opponent)
          : t('Checkmate by level {n}, {name}.', opponent)
        : outcome.reason === 'resign'
          ? t('You resigned against level {n}, {name}.', opponent)
          : t(DRAW_TEXT[outcome.reason]);
    const overlay = openOverlay(root, `<div class="arcade-modal" role="dialog" aria-label="${title}">
      ${isBest ? `<span class="arcade-badge-best">${t('New highest level')}</span>` : ''}
      <h2>${title}</h2><p>${text}${practice ? ` ${t('This was a practice game, so it does not count.')}` : ''}</p>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="review">${t('Review Game')}</button>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="new">${t('New Game')}</button>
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
    cancelDrag();
    dismissPrompt();
    closeSetup?.();
    ctx.saveState({ v: 1, record });
    game = new ChessGame();
    started = false;
    practice = false;
    viewPly = 0;
    selected = -1;
    render();

    closeSetup = openSetupCard(root, {
      label: t('New chess game'),
      levels: LEVELS.map((l, i) => ({
        name: t(l.name),
        description: t(l.description),
        note: recordNote(record[i]),
      })),
      level,
      sides: [
        { id: 'white', label: t('White'), iconHtml: pieceSvg(KING) },
        { id: 'black', label: t('Black'), iconHtml: pieceSvg(-KING) },
        { id: 'random', label: t('Random'), iconHtml: pieceSvg(KING) + pieceSvg(-KING) },
      ],
      side,
      audio: ctx.audio,
      onLevel: (n) => ctx.onScoreUpdate(n),
      onStart: (n, s) => {
        level = n;
        side = s as Side;
        startGame();
      },
    });
  }

  function startGame(): void {
    closeSetup = null;
    const white = side === 'random' ? Math.random() < 0.5 : side === 'white';
    color = white ? WHITE : BLACK;
    started = true;
    buildBoard();
    save();
    render();
    think();
  }

  function requestNewGame(): void {
    if (closeSetup || (closePrompt && !game.outcome)) return;
    if (game.outcome || game.movesBy(color) === 0) {
      openSetup();
      return;
    }
    ask({
      title: t('Start a new game?'),
      message: practice
        ? t('You can’t return to the game you are playing now.')
        : t('You can’t return to the game you are playing now. It won’t count in your record.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('New Game'),
      onConfirm: openSetup,
    });
  }

  function ask(opts: Omit<ConfirmOptions, 'onCancel'>): void {
    cancelDrag();
    closePrompt = openConfirm(root, {
      ...opts,
      onCancel: () => {
        closePrompt = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closePrompt = null;
        ctx.audio.playClick();
        opts.onConfirm();
      },
    });
  }

  function requestTakeBack(): void {
    if (!started || shellPaused || closePrompt || game.movesBy(color) === 0) return;
    if (practice) {
      ctx.audio.playClick();
      takeBack();
      return;
    }
    ask({
      title: t('Take back your move?'),
      message: game.outcome
        ? t('You carry on in a practice game. The result you already have stays.')
        : t('This becomes a practice game: it won’t count for your highest level or your record.'),
      cancelLabel: t('Cancel'),
      confirmLabel: t('Take Back'),
      onConfirm: takeBack,
    });
  }

  function takeBack(): void {
    thinker.stop();
    cancelDrag();
    if (!game.takeBack(color)) return;
    practice = true;
    selected = -1;
    viewPly = game.history.length;
    save();
    render();
  }

  function requestResign(): void {
    if (!started || shellPaused || closePrompt || game.outcome || game.movesBy(color) === 0) return;
    ask({
      title: t('Resign this game?'),
      message: practice
        ? t('The computer wins. This is a practice game, so it does not count.')
        : t('The computer wins, and it counts as a loss.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('Resign'),
      onConfirm: () => {
        if (!game.resign(color)) return;
        thinker.stop();
        selected = -1;
        viewPly = game.history.length;
        save();
        render();
        finish();
      },
    });
  }

  // =========================================================================
  // Input
  // =========================================================================
  function squareAt(x: number, y: number): number {
    const box = pieceLayer.getBoundingClientRect();
    const col = Math.floor(((x - box.left) / box.width) * 8);
    const row = Math.floor(((y - box.top) / box.height) * 8);
    return col < 0 || col > 7 || row < 0 || row > 7 ? -1 : squareAtCell(col, row);
  }

  function cancelDrag(): void {
    if (!drag) return;
    drag.el?.classList.remove('is-dragging');
    if (drag.el) drag.el.style.transform = '';
    drag = null;
  }

  boardEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    e.preventDefault(); // no focus, so the arrow keys keep stepping through the moves
    (document.activeElement as HTMLElement | null)?.blur();
    // Pressing the board while looking back returns to the game
    if (started && !game.outcome && !isLive() && !closePrompt) {
      showPly(game.history.length);
      return;
    }
    if (!canMove()) return;
    const sq = squareAt(e.clientX, e.clientY);
    if (sq < 0) return;
    if (game.position.board[sq] * color <= 0) {
      chooseSquare(sq);
      return;
    }
    const wasSelected = sq === selected;
    selected = sq;
    render();
    drag = { from: sq, id: e.pointerId, x: e.clientX, y: e.clientY, el: pieceEls.get(sq) ?? null, moved: false, wasSelected };
    boardEl.setPointerCapture(e.pointerId);
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !drag.el) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
    drag.moved = true;
    drag.el.classList.add('is-dragging');
    drag.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.12)`;
  });
  boardEl.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { from, moved, wasSelected } = drag;
    cancelDrag();
    const to = squareAt(e.clientX, e.clientY);
    if (moved && to !== from) {
      if (to >= 0) tryMove(from, to, false);
    } else if (!moved && wasSelected) {
      selected = -1;
      render();
    }
  });
  boardEl.addEventListener('pointercancel', cancelDrag);
  boardEl.addEventListener('lostpointercapture', cancelDrag);

  boardEl.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step || cursor < 0) return;
    const col = Math.max(0, Math.min(7, columnOf(cursor) + step[0]));
    const row = Math.max(0, Math.min(7, rowOf(cursor) + step[1]));
    squareEls.get(squareAtCell(col, row))!.focus();
  });

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || shellPaused || closePrompt || !started) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyZ' && !e.repeat) requestTakeBack();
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
  const saved = restoreGame(stored);
  if (saved) {
    ({ game, level, color, practice } = saved);
    side = color === WHITE ? 'white' : 'black';
    started = true;
    viewPly = game.history.length;
  }
  buildBoard();
  if (saved) {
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
      cancelDrag();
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
      if (closePrompt) {
        dismissPrompt();
        return true;
      }
      if (selected < 0) return false;
      cancelDrag();
      selected = -1;
      render();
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
