import { audio } from '../core/audio';
import { formatBestWithUnit, GAMES } from '../core/registry';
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

const SOUND_OFF_SVG = `<svg class="icon-svg icon-sound" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
  <line x1="22" y1="9" x2="16" y2="15"/>
  <line x1="16" y1="9" x2="22" y2="15"/>
</svg>`;

const SOUND_ON_SVG = `<svg class="icon-svg icon-sound is-unmuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
  <path class="sound-wave sound-wave-1" d="M15.5 8.5a5 5 0 0 1 0 7"/>
  <path class="sound-wave sound-wave-2" d="M19 5a9.5 9.5 0 0 1 0 14"/>
</svg>`;

const MOON_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>
</svg>`;

const SUN_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="4"/>
  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
</svg>`;

const SURPRISE_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="3" y="3" width="18" height="18" rx="4"/>
  <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/>
  <circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/>
  <circle cx="12" cy="12" r="1.2" fill="currentColor"/>
  <circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/>
  <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/>
</svg>`;

function pickSurpriseGameId(): string {
  const recent = storage.getRecentGameIds(GAMES.length);
  const lastPlayed = recent[0];
  const recentSet = new Set(recent);

  const candidates =
    GAMES.length > 1 && lastPlayed
      ? GAMES.filter((g) => g.id !== lastPlayed)
      : [...GAMES];

  // Weight unplayed games 3x higher than already-played games
  const weighted: string[] = [];
  for (const g of candidates) {
    const isUnplayed = !recentSet.has(g.id) && storage.getBest(g.id) === null;
    const copies = isUnplayed ? 3 : 1;
    for (let i = 0; i < copies; i++) {
      weighted.push(g.id);
    }
  }

  const index = Math.floor(Math.random() * weighted.length);
  return weighted[index] ?? GAMES[0].id;
}

export function renderPortal(root: HTMLElement, opts: PortalOptions): () => void {
  let activeGenre: 'All' | GameGenre = 'All';

  const shell = document.createElement('div');
  shell.className = 'portal-shell';

  // Sticky Studio Header
  const header = document.createElement('header');
  header.className = 'portal-header';

  const headerInner = document.createElement('div');
  headerInner.className = 'portal-header-inner';

  const brand = document.createElement('div');
  brand.className = 'portal-brand';
  brand.innerHTML = `${LOGO_SVG}<div><h1 class="portal-title">PolyArcade</h1><p class="portal-subtitle">Minimalist 2D Geometric Studio · 7 Self-Contained Games</p></div>`;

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
    muteBtn.innerHTML = `${muted ? SOUND_OFF_SVG : SOUND_ON_SVG}<span>${muted ? 'Sound: Off' : 'Sound: On'}</span>`;
    muteBtn.setAttribute('aria-pressed', String(!muted));
    muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    muteBtn.title = muted ? 'Enable Web Audio synth' : 'Mute sound';

    const mode = themeManager.getMode();
    themeBtn.innerHTML = `${mode === 'dark' ? MOON_SVG : SUN_SVG}<span>${mode === 'dark' ? 'Dark Slate' : 'Daylight'}</span>`;
    themeBtn.setAttribute('aria-label', 'Toggle color theme');
    themeBtn.title = mode === 'dark' ? 'Switch to Daylight Office theme' : 'Switch to Dark Slate theme';
  };

  muteBtn.addEventListener('click', () => {
    muteBtn.blur();
    audio.toggleMute();
    if (!audio.isMuted()) {
      audio.playClick();
    }
    syncControlLabels();
  });

  themeBtn.addEventListener('click', () => {
    themeBtn.blur();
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

  // Compact Sub-Header Utility Row
  const toolbar = document.createElement('div');
  toolbar.className = 'portal-toolbar';

  const stats = storage.getStatsSummary(GAMES.map((g) => g.id));
  const statsPill = document.createElement('div');
  statsPill.className = 'portal-stats-pill';
  const bestWord = stats.bestCount === 1 ? 'Best' : 'Bests';
  statsPill.innerHTML = `<span class="portal-stats-dot" aria-hidden="true"></span><span><strong>${stats.playedCount} / ${stats.totalGames}</strong> Played · <strong>${stats.bestCount}</strong> ${bestWord}</span>`;

  const filterBar = document.createElement('div');
  filterBar.className = 'filter-bar';
  filterBar.setAttribute('role', 'tablist');
  filterBar.setAttribute('aria-label', 'Filter games by genre');

  const surpriseBtn = document.createElement('button');
  surpriseBtn.type = 'button';
  surpriseBtn.className = 'arcade-btn arcade-btn-sm portal-surprise-btn';
  surpriseBtn.innerHTML = `${SURPRISE_SVG}<span>Surprise Me</span>`;
  surpriseBtn.title = 'Launch a random game (prioritizing unplayed titles)';
  surpriseBtn.addEventListener('click', () => {
    surpriseBtn.blur();
    audio.playClick();
    opts.onPlay(pickSurpriseGameId());
  });

  toolbar.append(statsPill, filterBar, surpriseBtn);

  const grid = document.createElement('section');
  grid.className = 'catalog-grid';
  grid.setAttribute('aria-label', 'Game catalog');

  const recentIds = storage.getRecentGameIds(GAMES.length);
  const mostRecentId = recentIds[0] ?? null;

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
        pill.blur();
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
    const isAll = activeGenre === 'All';
    grid.className = isAll
      ? 'catalog-grid catalog-grid--bento'
      : 'catalog-grid catalog-grid--filtered';

    const list = isAll ? GAMES : GAMES.filter((g) => g.genre === activeGenre);

    for (const meta of list) {
      const card = document.createElement('article');
      card.className = 'game-card';
      card.style.setProperty('--card-accent', meta.accentColor);
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Play ${meta.title}`);

      const thumb = document.createElement('div');
      thumb.className = 'game-card-thumb';
      thumb.innerHTML = meta.thumbnailSvg;

      // Max 2 corner badges on thumb: top-left Recent/Session + top-right Genre
      const isRecent = mostRecentId === meta.id;
      const topLeftText = isRecent ? 'Recent' : meta.sessionLength;
      if (topLeftText) {
        const sessionTag = document.createElement('span');
        sessionTag.className = `game-card-session${isRecent ? ' is-recent' : ''}`;
        sessionTag.textContent = topLeftText;
        thumb.append(sessionTag);
      }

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
      bestLabel.textContent = 'BEST';

      const bestValue = document.createElement('span');
      bestValue.className = 'game-card-best-value';
      bestValue.textContent = formatBestWithUnit(meta, storage.getBest(meta.id));

      bestWrap.append(bestLabel, bestValue);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'arcade-btn arcade-btn-primary arcade-btn-sm';
      playBtn.textContent = 'Play →';
      playBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        playBtn.blur();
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
  main.append(toolbar, grid);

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
