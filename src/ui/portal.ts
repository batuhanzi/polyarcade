import { audio } from '../core/audio';
import { formatGameScore, GAMES } from '../core/registry';
import { storage } from '../core/storage';
import { themeManager } from '../core/theme';
import type { GameGenre } from '../core/types';

export interface PortalOptions {
  onPlay: (gameId: string) => void;
}

const GENRES: readonly ('All' | GameGenre)[] = [
  'All',
  'Arcade',
  'Physics',
  'Puzzle',
  'Card',
  'Idle',
];

const LOGO_SVG = `<svg class="portal-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true">
  <rect width="64" height="64" rx="14" fill="var(--surface)"/>
  <polygon points="32,9 53,21 53,43 32,55 11,43 11,21" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linejoin="round"/>
  <polygon points="32,20 44,41 20,41" fill="var(--accent)" fill-opacity="0.35" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

export function renderPortal(root: HTMLElement, opts: PortalOptions): () => void {
  let activeGenre: 'All' | GameGenre = 'All';

  const shell = document.createElement('div');
  shell.className = 'portal-shell';

  // Header
  const header = document.createElement('header');
  header.className = 'portal-header';

  const headerInner = document.createElement('div');
  headerInner.className = 'portal-header-inner';

  const brand = document.createElement('div');
  brand.className = 'portal-brand';
  brand.innerHTML = `${LOGO_SVG}<div><h1 class="portal-title">PolyArcade</h1><p class="portal-subtitle">Minimalist 2D Geometric Arcade · 7 Self-Contained Games</p></div>`;

  const controls = document.createElement('div');
  controls.className = 'portal-controls';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'arcade-btn arcade-btn-sm';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'arcade-btn arcade-btn-sm';

  const syncControlLabels = (): void => {
    const muted = audio.isMuted();
    muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    muteBtn.setAttribute('aria-pressed', String(!muted));

    const mode = themeManager.getMode();
    themeBtn.textContent = mode === 'dark' ? 'Theme: Dark Slate' : 'Theme: Daylight';
    themeBtn.setAttribute('aria-label', 'Toggle color theme');
  };

  muteBtn.addEventListener('click', () => {
    audio.toggleMute();
    if (!audio.isMuted()) {
      audio.playClick();
    }
    syncControlLabels();
  });

  themeBtn.addEventListener('click', () => {
    themeManager.toggle();
    audio.playClick();
    syncControlLabels();
  });

  syncControlLabels();
  controls.append(muteBtn, themeBtn);
  headerInner.append(brand, controls);
  header.append(headerInner);

  // Main
  const main = document.createElement('main');
  main.className = 'portal-main';

  const filterBar = document.createElement('div');
  filterBar.className = 'filter-bar';
  filterBar.setAttribute('role', 'tablist');
  filterBar.setAttribute('aria-label', 'Filter games by genre');

  const grid = document.createElement('section');
  grid.className = 'catalog-grid';
  grid.setAttribute('aria-label', 'Game catalog');

  const renderFilters = (): void => {
    filterBar.replaceChildren();
    for (const genre of GENRES) {
      const count =
        genre === 'All'
          ? GAMES.length
          : GAMES.filter((g) => g.genre === genre).length;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `filter-pill${activeGenre === genre ? ' is-active' : ''}`;
      pill.setAttribute('role', 'tab');
      pill.setAttribute('aria-selected', String(activeGenre === genre));
      pill.textContent = `${genre} (${count})`;
      pill.addEventListener('click', () => {
        activeGenre = genre;
        audio.playClick();
        renderFilters();
        renderGrid();
      });
      filterBar.append(pill);
    }
  };

  const renderGrid = (): void => {
    grid.replaceChildren();
    const list =
      activeGenre === 'All'
        ? GAMES
        : GAMES.filter((g) => g.genre === activeGenre);

    for (const meta of list) {
      const card = document.createElement('article');
      card.className = 'game-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Play ${meta.title}`);

      const thumb = document.createElement('div');
      thumb.className = 'game-card-thumb';
      thumb.innerHTML = meta.thumbnailSvg;

      const genreTag = document.createElement('span');
      genreTag.className = 'game-card-genre';
      genreTag.textContent = meta.genre;
      thumb.append(genreTag);

      const body = document.createElement('div');
      body.className = 'game-card-body';

      const title = document.createElement('h2');
      title.className = 'game-card-title';
      title.textContent = meta.title;

      const tagline = document.createElement('p');
      tagline.className = 'game-card-tagline';
      tagline.textContent = meta.tagline;

      const footer = document.createElement('div');
      footer.className = 'game-card-footer';

      const bestWrap = document.createElement('div');
      bestWrap.className = 'game-card-best';

      const bestLabel = document.createElement('span');
      bestLabel.className = 'game-card-best-label';
      bestLabel.textContent = meta.lowerIsBetter ? 'Best (Lowest)' : 'Personal Best';

      const bestValue = document.createElement('span');
      bestValue.className = 'game-card-best-value';
      bestValue.textContent = formatGameScore(meta, storage.getBest(meta.id));

      bestWrap.append(bestLabel, bestValue);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'arcade-btn arcade-btn-primary arcade-btn-sm';
      playBtn.textContent = 'Play';
      playBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        audio.playClick();
        opts.onPlay(meta.id);
      });

      footer.append(bestWrap, playBtn);
      body.append(title, tagline, footer);
      card.append(thumb, body);

      card.addEventListener('click', () => {
        audio.playClick();
        opts.onPlay(meta.id);
      });

      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          audio.playClick();
          opts.onPlay(meta.id);
        }
      });

      grid.append(card);
    }
  };

  renderFilters();
  renderGrid();
  main.append(filterBar, grid);

  const footer = document.createElement('footer');
  footer.className = 'portal-footer';
  footer.innerHTML =
    '<span>Zero external requests · Runs 100% locally in your browser</span><span>Scores & saves stored privately on this device</span>';

  shell.append(header, main, footer);
  root.replaceChildren(shell);

  const unsubTheme = themeManager.onChange(syncControlLabels);
  const unsubAudio = audio.onChange(syncControlLabels);

  return () => {
    unsubTheme();
    unsubAudio();
  };
}
