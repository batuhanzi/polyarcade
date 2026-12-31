import type { AudioSynth } from '../types';
import { t } from './tr';

/** Games in a match: 1, or a best of 3 */
export type MatchLength = 1 | 3;

export interface SetupOptions {
  /** Accessible name, such as "New chess game" */
  label: string;
  /** `note` stands at the end of the row, such as the player's record against that level */
  levels: readonly { name: string; description: string; note?: string }[];
  level: number;
  /** iconHtml is trusted markup from the game */
  sides: readonly { id: string; label: string; iconHtml: string }[];
  side: string;
  /** Offers a single game or a best of three, starting with this choice */
  matchLength?: MatchLength;
  audio: AudioSynth;
  onLevel: (level: number) => void;
  onStart: (level: number, side: string, matchLength: MatchLength) => void;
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
  let matchLength: MatchLength = opts.matchLength ?? 1;
  const overlay = openOverlay(
    root,
    `<div class="arcade-modal bd-setup" role="dialog" aria-label="${opts.label}">
      <h2>${t('New game')}</h2>
      <div class="bd-levels" role="group" aria-label="${t('Level')}">${opts.levels
        .map(
          (l, i) => `<button type="button" class="bd-level" data-level="${i + 1}">
          <span class="bd-level-no">${i + 1}</span>
          <span><b>${l.name}</b><small>${l.description}</small></span>${l.note ? `<span class="bd-level-note">${l.note}</span>` : ''}</button>`
        )
        .join('')}</div>
      <div class="bd-colors" role="group" aria-label="${t('Your colour')}">${opts.sides
        .map(
          (s) =>
            `<button type="button" class="bd-color" data-side="${s.id}"><span class="bd-color-icon">${s.iconHtml}</span>${s.label}</button>`
        )
        .join('')}</div>
      ${
        opts.matchLength
          ? `<div class="bd-match" role="group" aria-label="${t('Match')}">
        <button type="button" class="bd-color" data-match="1">${t('Single game')}</button>
        <button type="button" class="bd-color" data-match="3">${t('Best of three')}</button></div>`
          : ''
      }
      <div class="arcade-modal-actions">
        <button type="button" class="arcade-btn arcade-btn-primary" data-act="start">${t('Start Game')}</button>
      </div></div>`
  );

  const sync = (): void => {
    overlay.querySelectorAll<HTMLElement>('[data-level], [data-side], [data-match]').forEach((btn) => {
      const { level: l, side: s, match } = btn.dataset;
      const on = l ? Number(l) === level : match ? Number(match) === matchLength : s === side;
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
      opts.onStart(level, side, matchLength);
      return;
    }
    if (btn.dataset.level) {
      level = Number(btn.dataset.level);
      opts.onLevel(level);
    }
    if (btn.dataset.side) side = btn.dataset.side;
    if (btn.dataset.match) matchLength = btn.dataset.match === '3' ? 3 : 1;
    sync();
  });
  sync();
  opts.onLevel(level);
  return () => overlay.remove();
}
