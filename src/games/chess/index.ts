import { openConfirm } from '../../core/confirm';
import type { GameContext, GameInstance } from '../../core/types';
import { LEVELS, chooseMove } from './ai';
import { ChessGame, restoreGame, type EndReason, type SavedChess } from './game';
import { pieceName, pieceSvg } from './pieces';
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

/** The computer waits at least this long, so its move is easy to follow */
const MIN_THINK_MS = 450;
const DRAG_START_PX = 5;
const PIECE_POINTS = [0, 1, 3, 3, 5, 9, 0];

const DRAW_TEXT: Record<Exclude<EndReason, 'checkmate'>, string> = {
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

  /** Position shown on the board; follows the game unless the player steps back */
  let viewPly = 0;
  let selected = -1;
  let cursor = -1;
  let drag: { from: number; id: number; x: number; y: number; el: HTMLElement | null; moved: boolean; wasSelected: boolean } | null = null;

  let worker: Worker | null = null;
  let thinkTimer: number | null = null;

  /** Closes the open prompt (setup excluded: a game has to be chosen there) */
  let closePrompt: (() => void) | null = null;
  let setupOverlay: HTMLElement | null = null;

  // =========================================================================
  // DOM
  // =========================================================================
  const root = document.createElement('div');
  root.className = 'ch-root';
  root.innerHTML = `
    <div class="ch-layout">
      <div class="ch-board" role="group" aria-label="Chess board"></div>
      <div class="ch-panel">
        <div class="ch-side" data-el="top"></div>
        <div class="ch-status" data-el="status" role="status"></div>
        <div class="ch-moves" data-el="moves" role="group" aria-label="Moves"></div>
        <div class="ch-nav">
          <button type="button" class="arcade-btn" data-nav="first" aria-label="First position">«</button>
          <button type="button" class="arcade-btn" data-nav="prev" aria-label="Previous move">‹</button>
          <button type="button" class="arcade-btn" data-nav="next" aria-label="Next move">›</button>
          <button type="button" class="arcade-btn" data-nav="last" aria-label="Latest position">»</button>
          <button type="button" class="arcade-btn" data-nav="new">New Game</button>
        </div>
        <div class="ch-side" data-el="bottom"></div>
      </div>
    </div>`;
  ctx.container.appendChild(root);

  const el = (name: string): HTMLElement => root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
  const boardEl = root.querySelector<HTMLElement>('.ch-board')!;
  const topEl = el('top');
  const bottomEl = el('bottom');
  const statusEl = el('status');
  const movesEl = el('moves');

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
        squareName(sq) + (piece ? `, ${pieceName(piece)}` : '') + (isTarget ? ', legal move' : '')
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
    const name = who === color ? 'You' : `Computer · ${LEVELS[level - 1].name}`;
    node.innerHTML = `<span class="ch-side-dot ${who === WHITE ? 'is-white' : 'is-black'}"></span>
      <span class="ch-side-name">${name}</span>
      <span class="ch-taken">${taken.map(pieceSvg).join('')}${lead > 0 ? `<b>+${lead}</b>` : ''}</span>`;
  }

  function statusText(): string {
    if (!started) return 'Choose a level to begin';
    if (!isLive()) return `Looking back: move ${viewPly} of ${game.history.length}`;
    const { outcome } = game;
    if (outcome) {
      if (outcome.winner === null) return 'Draw';
      return outcome.winner === color ? 'Checkmate. You win!' : 'Checkmate. The computer wins';
    }
    if (game.turn !== color) return 'Computer is thinking…';
    return game.history.at(-1)?.isCheck ? 'You are in check' : 'Your move';
  }

  function renderPanel(): void {
    renderSide(topEl, -color as Color);
    renderSide(bottomEl, color);
    statusEl.textContent = statusText();
    statusEl.classList.toggle('is-reviewing', started && !isLive());

    movesEl.replaceChildren();
    let row: HTMLElement | null = null;
    let current: HTMLElement | null = null;
    game.history.forEach((move, i) => {
      if (i % 2 === 0) {
        row = document.createElement('div');
        row.className = 'ch-move-row';
        row.insertAdjacentHTML('beforeend', `<span class="ch-move-no">${i / 2 + 1}.</span>`);
        movesEl.appendChild(row);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ch-move';
      btn.textContent = move.san;
      btn.dataset.ply = String(i + 1);
      if (i + 1 === viewPly) {
        btn.classList.add('is-current');
        btn.setAttribute('aria-current', 'true');
        current = btn;
      }
      row!.appendChild(btn);
    });
    if (game.history.length === 0) {
      movesEl.insertAdjacentHTML('beforeend', '<p class="ch-empty">Moves will appear here.</p>');
    }
    if (current) {
      const node = current as HTMLElement;
      const box = movesEl.getBoundingClientRect();
      const at = node.getBoundingClientRect();
      if (at.top < box.top || at.bottom > box.bottom) {
        movesEl.scrollTop += at.top - box.top - box.height / 2 + at.height / 2;
      }
    } else {
      movesEl.scrollTop = 0;
    }

    const setDisabled = (names: string[], disabled: boolean): void => {
      for (const name of names) {
        root.querySelector<HTMLButtonElement>(`[data-nav="${name}"]`)!.disabled = disabled;
      }
    };
    setDisabled(['first', 'prev'], viewPly === 0);
    setDisabled(['next', 'last'], isLive());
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
    ctx.saveState(data);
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

  function stopThinking(): void {
    worker?.terminate();
    worker = null;
    if (thinkTimer !== null) window.clearTimeout(thinkTimer);
    thinkTimer = null;
  }

  function think(): void {
    stopThinking();
    if (destroyed || shellPaused || !started || game.outcome || game.turn === color) return;
    const request: ThinkRequest = { moves: game.history.map((m) => m.uci), level };
    const startedAt = performance.now();
    const answer = (uci: string | null): void => {
      stopThinking();
      thinkTimer = window.setTimeout(
        () => {
          thinkTimer = null;
          if (uci) playMove(uci, true);
        },
        Math.max(0, MIN_THINK_MS - (performance.now() - startedAt))
      );
    };
    // If the background worker cannot start, think briefly on the page instead
    const thinkHere = (): void => answer(chooseMove(request.moves, request.level, Math.random, 300));
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<string | null>) => answer(e.data);
      worker.onerror = thinkHere;
      worker.postMessage(request);
    } catch {
      thinkHere();
    }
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
  function openOverlay(html: string): HTMLElement {
    const overlay = document.createElement('div');
    overlay.className = 'arcade-overlay ch-overlay';
    overlay.innerHTML = html;
    overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
    root.appendChild(overlay);
    return overlay;
  }

  function dismissPrompt(): void {
    closePrompt?.();
    closePrompt = null;
  }

  function openPromotion(uci: string): void {
    const overlay = openOverlay(`<div class="arcade-modal" role="dialog" aria-label="Promote pawn">
      <h2>Promote your pawn</h2>
      <div class="ch-promote">${[QUEEN, ROOK, BISHOP, KNIGHT]
        .map(
          (type) =>
            `<button type="button" class="arcade-btn" data-promote="${' pnbrqk'[type]}" aria-label="${pieceName(type * color)}">${pieceSvg(type * color)}</button>`
        )
        .join('')}</div></div>`);
    closePrompt = () => overlay.remove();
    overlay.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-promote]');
      if (!btn) return;
      dismissPrompt();
      playMove(uci + btn.dataset.promote, true);
    });
  }

  function finish(): void {
    dismissPrompt(); // the computer can end the game while the restart question is open
    const outcome = game.outcome!;
    const won = outcome.winner === color;
    const isBest = won && ctx.submitScore(level);
    if (won) ctx.audio.playWin();
    else ctx.audio.playFail();

    const title = won ? 'You win!' : outcome.winner === null ? 'Draw' : 'The computer wins';
    const text =
      outcome.reason === 'checkmate'
        ? won
          ? `Checkmate. You beat level ${level}, ${LEVELS[level - 1].name}.`
          : `Checkmate by level ${level}, ${LEVELS[level - 1].name}.`
        : DRAW_TEXT[outcome.reason];
    const overlay = openOverlay(`<div class="arcade-modal" role="dialog" aria-label="${title}">
      ${isBest ? '<span class="arcade-badge-best">New highest level</span>' : ''}
      <h2>${title}</h2><p>${text}</p>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn" data-act="review">Review Game</button>
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="new">New Game</button>
      </div></div>`);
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
    stopThinking();
    cancelDrag();
    dismissPrompt();
    setupOverlay?.remove();
    ctx.clearState();
    game = new ChessGame();
    started = false;
    viewPly = 0;
    selected = -1;
    render();

    const overlay = openOverlay(`<div class="arcade-modal ch-setup" role="dialog" aria-label="New chess game">
      <h2>New game</h2>
      <div class="ch-levels" role="group" aria-label="Level">${LEVELS.map(
        (l, i) => `<button type="button" class="ch-level" data-level="${i + 1}">
          <span class="ch-level-no">${i + 1}</span>
          <span><b>${l.name}</b><small>${l.description}</small></span></button>`
      ).join('')}</div>
      <div class="ch-colors" role="group" aria-label="Your colour">${(['white', 'black', 'random'] as const)
        .map((s) => {
          const icon =
            s === 'random'
              ? `${pieceSvg(KING)}${pieceSvg(-KING)}`
              : pieceSvg(s === 'white' ? KING : -KING);
          return `<button type="button" class="ch-color" data-side="${s}"><span class="ch-color-icon">${icon}</span>${s[0].toUpperCase()}${s.slice(1)}</button>`;
        })
        .join('')}</div>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="start">Start Game</button>
      </div></div>`);
    setupOverlay = overlay;

    const sync = (): void => {
      overlay.querySelectorAll<HTMLElement>('[data-level], [data-side]').forEach((btn) => {
        const on = btn.dataset.level ? Number(btn.dataset.level) === level : btn.dataset.side === side;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      ctx.onScoreUpdate(level);
    };
    overlay.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!btn) return;
      // Keep the focus for someone using the keyboard
      if (e.detail > 0) btn.blur();
      ctx.audio.playClick();
      if (btn.dataset.act === 'start') {
        startGame();
        return;
      }
      if (btn.dataset.level) level = Number(btn.dataset.level);
      if (btn.dataset.side) side = btn.dataset.side as Side;
      sync();
    });
    sync();
  }

  function startGame(): void {
    setupOverlay?.remove();
    setupOverlay = null;
    const white = side === 'random' ? Math.random() < 0.5 : side === 'white';
    color = white ? WHITE : BLACK;
    started = true;
    buildBoard();
    save();
    render();
    think();
  }

  function requestNewGame(): void {
    if (setupOverlay || (closePrompt && !game.outcome)) return;
    const playerMoves = game.history.filter((_, i) => (i % 2 === 0) === (color === WHITE)).length;
    if (game.outcome || playerMoves === 0) {
      openSetup();
      return;
    }
    cancelDrag();
    const close = openConfirm(root, {
      title: 'Start a new game?',
      message: 'The game you are playing now will be lost.',
      cancelLabel: 'Keep Playing',
      confirmLabel: 'New Game',
      onCancel: () => {
        closePrompt = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closePrompt = null;
        ctx.audio.playClick();
        openSetup();
      },
    });
    closePrompt = close;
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

  root.addEventListener('keydown', (e) => {
    // The stage blocks Space for games; here it presses the focused button or square
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) e.stopPropagation();
  });

  root.querySelector('.ch-panel')!.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!btn || shellPaused || !started) return;
    if ((e as MouseEvent).detail > 0) btn.blur();
    if (btn.dataset.ply) {
      const ply = btn.dataset.ply;
      showPly(Number(ply));
      // The list was rebuilt, so give a keyboard user their place back
      if ((e as MouseEvent).detail === 0) {
        movesEl.querySelector<HTMLElement>(`[data-ply="${ply}"]`)?.focus();
      }
      return;
    }
    if (btn.dataset.nav === 'new') requestNewGame();
    else if (btn.dataset.nav === 'first') showPly(0);
    else if (btn.dataset.nav === 'prev') showPly(viewPly - 1);
    else if (btn.dataset.nav === 'next') showPly(viewPly + 1);
    else if (btn.dataset.nav === 'last') showPly(game.history.length);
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
      stopThinking();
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
      stopThinking();
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}
