import type { AudioSynth } from '../types';

export interface SetupOptions {
  /** Accessible name, such as "New chess game" */
  label: string;
  levels: readonly { name: string; description: string }[];
  level: number;
  /** iconHtml is trusted markup from the game */
  sides: readonly { id: string; label: string; iconHtml: string }[];
  side: string;
  audio: AudioSynth;
  onLevel: (level: number) => void;
  onStart: (level: number, side: string) => void;
}

/** Adds a scrollable prompt over a board game. */
export function openOverlay(root: HTMLElement, html: string): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = 'arcade-overlay bd-overlay';
  overlay.innerHTML = html;
  overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.appendChild(overlay);
  return overlay;
}

/** The "New game" card: level, colour, Start. Returns a function that closes it. */
export function openSetupCard(root: HTMLElement, opts: SetupOptions): () => void {
  let { level, side } = opts;
  const overlay = openOverlay(
    root,
    `<div class="arcade-modal bd-setup" role="dialog" aria-label="${opts.label}">
      <h2>New game</h2>
      <div class="bd-levels" role="group" aria-label="Level">${opts.levels
        .map(
          (l, i) => `<button type="button" class="bd-level" data-level="${i + 1}">
          <span class="bd-level-no">${i + 1}</span>
          <span><b>${l.name}</b><small>${l.description}</small></span></button>`
        )
        .join('')}</div>
      <div class="bd-colors" role="group" aria-label="Your colour">${opts.sides
        .map(
          (s) =>
            `<button type="button" class="bd-color" data-side="${s.id}"><span class="bd-color-icon">${s.iconHtml}</span>${s.label}</button>`
        )
        .join('')}</div>
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="start">Start Game</button>
      </div></div>`
  );

  const sync = (): void => {
    overlay.querySelectorAll<HTMLElement>('[data-level], [data-side]').forEach((btn) => {
      const on = btn.dataset.level ? Number(btn.dataset.level) === level : btn.dataset.side === side;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  };
  overlay.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!btn) return;
    // Keep the focus for someone using the keyboard
    if (e.detail > 0) btn.blur();
    opts.audio.playClick();
    if (btn.dataset.act === 'start') {
      overlay.remove();
      opts.onStart(level, side);
      return;
    }
    if (btn.dataset.level) {
      level = Number(btn.dataset.level);
      opts.onLevel(level);
    }
    if (btn.dataset.side) side = btn.dataset.side;
    sync();
  });
  sync();
  opts.onLevel(level);
  return () => overlay.remove();
}
