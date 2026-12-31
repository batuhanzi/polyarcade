import './board.css';
import { t } from './tr';

export interface BoardAction {
  id: string;
  label: string;
  /** Trusted markup, shown instead of the label where a phone has no room for it */
  iconHtml: string;
  onPress: () => void;
}

export interface BoardPanel {
  /** Add to ctx.container; prompts go inside it */
  root: HTMLElement;
  /** Empty square element for the game's board */
  boardEl: HTMLElement;
  /** Player rows, opponent on top */
  topEl: HTMLElement;
  bottomEl: HTMLElement;
  setStatus: (text: string, reviewing: boolean) => void;
  /** Lists the moves two to a row and marks the one on the board (ply 0 = start). */
  setMoves: (labels: readonly string[], viewPly: number) => void;
  setActionEnabled: (id: string, enabled: boolean) => void;
}

/** Board on one side; players, status, move list and review buttons on the other. */
export function createBoardPanel(opts: {
  boardLabel: string;
  onShowPly: (ply: number) => void;
  onNewGame: () => void;
  /** Extra buttons of this game, next to New Game */
  actions?: readonly BoardAction[];
}): BoardPanel {
  const actions = opts.actions ?? [];
  const root = document.createElement('div');
  root.className = 'bd-root';
  root.innerHTML = `
    <div class="bd-layout">
      <div class="bd-board" role="group" aria-label="${opts.boardLabel}"></div>
      <div class="bd-panel">
        <div class="bd-side" data-el="top"></div>
        <div class="bd-status" data-el="status" role="status"></div>
        <div class="bd-moves" data-el="moves" role="group" aria-label="${t('Moves')}"></div>
        <div class="bd-nav${actions.length ? ' has-actions' : ''}">
          <button type="button" class="arcade-btn" data-nav="first" aria-label="${t('First position')}">«</button>
          <button type="button" class="arcade-btn" data-nav="prev" aria-label="${t('Previous move')}">‹</button>
          <button type="button" class="arcade-btn" data-nav="next" aria-label="${t('Next move')}">›</button>
          <button type="button" class="arcade-btn" data-nav="last" aria-label="${t('Latest position')}">»</button>
          ${actions
            .map(
              (a) => `<button type="button" class="arcade-btn" data-action="${a.id}" aria-label="${a.label}">
            <span class="bd-action-icon">${a.iconHtml}</span><span class="bd-action-label">${a.label}</span></button>`
            )
            .join('')}
          <button type="button" class="arcade-btn" data-nav="new">${t('New Game')}</button>
        </div>
        <div class="bd-side" data-el="bottom"></div>
      </div>
    </div>`;
  const el = (name: string): HTMLElement => root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
  const statusEl = el('status');
  const movesEl = el('moves');
  let count = 0;
  let current = 0;

  root.addEventListener('keydown', (e) => {
    // The stage blocks Space for games; here it presses the focused button or square
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) e.stopPropagation();
  });

  root.querySelector<HTMLElement>('.bd-panel')!.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!btn) return;
    if (e.detail > 0) btn.blur();
    if (btn.dataset.ply) {
      const { ply } = btn.dataset;
      opts.onShowPly(Number(ply));
      // The list was rebuilt, so give a keyboard user their place back
      if (e.detail === 0) movesEl.querySelector<HTMLElement>(`[data-ply="${ply}"]`)?.focus();
      return;
    }
    const { nav, action } = btn.dataset;
    if (action) actions.find((a) => a.id === action)?.onPress();
    else if (nav === 'new') opts.onNewGame();
    else if (nav === 'first') opts.onShowPly(0);
    else if (nav === 'prev') opts.onShowPly(current - 1);
    else if (nav === 'next') opts.onShowPly(current + 1);
    else if (nav === 'last') opts.onShowPly(count);
  });

  function setMoves(labels: readonly string[], viewPly: number): void {
    count = labels.length;
    current = viewPly;
    movesEl.replaceChildren();
    let row: HTMLElement | null = null;
    let marked: HTMLElement | null = null;
    labels.forEach((label, i) => {
      if (i % 2 === 0) {
        row = document.createElement('div');
        row.className = 'bd-move-row';
        row.insertAdjacentHTML('beforeend', `<span class="bd-move-no">${i / 2 + 1}.</span>`);
        movesEl.appendChild(row);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bd-move';
      btn.textContent = label;
      btn.dataset.ply = String(i + 1);
      if (i + 1 === viewPly) {
        btn.classList.add('is-current');
        btn.setAttribute('aria-current', 'true');
        marked = btn;
      }
      row!.appendChild(btn);
    });
    if (count === 0) {
      movesEl.insertAdjacentHTML('beforeend', `<p class="bd-empty">${t('Moves will appear here.')}</p>`);
    }
    if (marked) {
      const box = movesEl.getBoundingClientRect();
      const at = (marked as HTMLElement).getBoundingClientRect();
      if (at.top < box.top || at.bottom > box.bottom) {
        movesEl.scrollTop += at.top - box.top - box.height / 2 + at.height / 2;
      }
    } else {
      movesEl.scrollTop = 0;
    }
    root.querySelectorAll<HTMLButtonElement>('.bd-nav [data-nav]').forEach((btn) => {
      const { nav } = btn.dataset;
      if (nav === 'first' || nav === 'prev') btn.disabled = viewPly === 0;
      else if (nav !== 'new') btn.disabled = viewPly === count;
    });
  }

  return {
    root,
    boardEl: root.querySelector<HTMLElement>('.bd-board')!,
    topEl: el('top'),
    bottomEl: el('bottom'),
    setStatus(text, reviewing) {
      statusEl.textContent = text;
      statusEl.classList.toggle('is-reviewing', reviewing);
    },
    setMoves,
    setActionEnabled(id, enabled) {
      root.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)!.disabled = !enabled;
    },
  };
}
