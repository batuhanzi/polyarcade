import { audio } from '../core/audio';
import { foldText, getLang, setLang, type Lang } from '../core/i18n';
import { CANONICAL_GENRES, formatBestWithUnit, GAMES, localizeGame } from '../core/registry';
import { storage } from '../core/storage';
import { t } from '../core/texts';
import { themeManager } from '../core/theme';
import type { GameGenre, GameMeta } from '../core/types';
import { bestText } from './best';

export interface PortalOptions {
  onPlay: (gameId: string) => void;
  /** The language has changed: build the page again */
  onLanguage: () => void;
  onLock?: () => void;
  isLocked?: () => boolean;
}

type ViewMode = 'grid' | 'genre';

type Filter = 'All' | 'Favourites' | GameGenre;

const FILTERS: readonly Filter[] = ['All', 'Favourites', ...CANONICAL_GENRES];
const CONTINUE_COUNT = 4;

/** Where the player was on this page, to return there after a game. Forgotten on reload. */
const place = {
  filter: 'All' as Filter,
  search: '',
  scrollY: 0,
  /** Scrolled into the list: distance from its top, because the rows above it can change */
  listOffset: null as number | null,
};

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

const SEARCH_SVG = `<svg class="portal-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="11" cy="11" r="7"/>
  <line x1="21" y1="21" x2="16.65" y2="16.65"/>
</svg>`;

const STAR_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
  <polygon points="12 3 14.8 8.9 21.2 9.7 16.5 14.1 17.7 20.5 12 17.4 6.3 20.5 7.5 14.1 2.8 9.7 9.2 8.9"/>
</svg>`;

const CALC_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="4" y="2" width="16" height="20" rx="2"/>
  <line x1="8" y1="6" x2="16" y2="6"/>
  <line x1="8" y1="11" x2="8.01" y2="11"/>
  <line x1="12" y1="11" x2="12.01" y2="11"/>
  <line x1="16" y1="11" x2="16.01" y2="11"/>
  <line x1="8" y1="15" x2="8.01" y2="15"/>
  <line x1="12" y1="15" x2="12.01" y2="15"/>
  <line x1="16" y1="15" x2="16.01" y2="15"/>
  <line x1="8" y1="19" x2="12" y2="19"/>
  <line x1="16" y1="19" x2="16.01" y2="19"/>
</svg>`;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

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

/** Finds a game by its texts in either language, with or without Turkish letters */
function matchesSearch(meta: GameMeta, query: string): boolean {
  const q = foldText(query.trim());
  const shown = localizeGame(meta);
  return [meta.title, meta.tagline, meta.genre, meta.id, shown.title, shown.tagline, t(meta.genre)].some((text) =>
    foldText(text).includes(q)
  );
}

export function renderPortal(root: HTMLElement, opts: PortalOptions): () => void {
  let favourites = new Set(storage.getFavourites());
  const gamesIn = (filter: Filter): readonly GameMeta[] => {
    if (filter === 'All') return GAMES;
    if (filter === 'Favourites') return GAMES.filter((g) => favourites.has(g.id));
    return GAMES.filter((g) => g.genre === filter);
  };

  let activeFilter: Filter = gamesIn(place.filter).length > 0 ? place.filter : 'All';
  let viewPref: ViewMode = storage.getPref<unknown>('catalogView', 'grid') === 'genre' ? 'genre' : 'grid';
  let searchQuery = place.search;

  const shell = document.createElement('div');
  shell.className = 'portal-shell';

  // Sticky Studio Header
  const header = document.createElement('header');
  header.className = 'portal-header';

  const headerInner = document.createElement('div');
  headerInner.className = 'portal-header-inner';

  const brand = document.createElement('div');
  brand.className = 'portal-brand';
  brand.innerHTML = `${LOGO_SVG}<div><h1 class="portal-title">PolyArcade</h1><p class="portal-subtitle">${t('Minimalist 2D Geometric Studio · {n} Self-Contained Games', { n: GAMES.length })}</p></div>`;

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
    muteBtn.innerHTML = `${muted ? SOUND_OFF_SVG : SOUND_ON_SVG}<span>${t(muted ? 'Sound: Off' : 'Sound: On')}</span>`;
    muteBtn.setAttribute('aria-pressed', String(!muted));
    muteBtn.setAttribute('aria-label', t(muted ? 'Unmute sound' : 'Mute sound'));
    muteBtn.title = t(muted ? 'Unmute sound' : 'Mute sound');

    const mode = themeManager.getMode();
    themeBtn.innerHTML = `${mode === 'dark' ? MOON_SVG : SUN_SVG}<span>${t(mode === 'dark' ? 'Dark Slate' : 'Daylight')}</span>`;
    themeBtn.setAttribute('aria-label', t('Toggle color theme'));
    themeBtn.title =
      t(mode === 'dark' ? 'Switch to Daylight Office theme' : 'Switch to Dark Slate theme');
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

  // Phones show only the language to switch to
  const langToggle = document.createElement('div');
  langToggle.className = 'portal-view-toggle portal-lang';
  langToggle.setAttribute('role', 'group');
  langToggle.setAttribute('aria-label', t('Language'));
  const languages: readonly [Lang, string][] = [
    ['tr', 'Türkçe'],
    ['en', 'English'],
  ];
  for (const [lang, name] of languages) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'portal-view-btn';
    btn.textContent = lang.toUpperCase();
    btn.lang = lang;
    btn.title = name;
    btn.setAttribute('aria-label', name);
    btn.setAttribute('aria-pressed', String(lang === getLang()));
    btn.classList.toggle('is-active', lang === getLang());
    btn.addEventListener('click', () => {
      btn.blur();
      if (lang === getLang()) return;
      setLang(lang);
      audio.playClick();
      opts.onLanguage();
    });
    langToggle.append(btn);
  }

  syncControlLabels();
  if (opts.onLock) {
    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';
    lockBtn.innerHTML = CALC_SVG;
    lockBtn.setAttribute('aria-label', t('Switch to Calculator'));
    lockBtn.title = t('Calculator (Alt+C)');
    lockBtn.addEventListener('click', () => {
      lockBtn.blur();
      opts.onLock?.();
    });
    controls.append(langToggle, muteBtn, themeBtn, lockBtn);
  } else {
    controls.append(langToggle, muteBtn, themeBtn);
  }
  headerInner.append(brand, controls);
  header.append(headerInner);

  // Main
  const main = document.createElement('main');
  main.className = 'portal-main';

  // Clean 2-Row Portal Toolbar
  const toolbar = document.createElement('div');
  toolbar.className = 'portal-toolbar';

  // Row 1: Stats Pill + Search Input + Surprise Me
  const row1 = document.createElement('div');
  row1.className = 'portal-toolbar-row';

  const stats = storage.getStatsSummary(GAMES.map((g) => g.id));
  const statsPill = document.createElement('div');
  statsPill.className = 'portal-stats-pill';
  const bestWord = t(stats.bestCount === 1 ? 'Best' : 'Bests');
  statsPill.innerHTML = `<span class="portal-stats-dot" aria-hidden="true"></span><span><strong>${stats.playedCount} / ${stats.totalGames}</strong> ${t('Played')} · <strong>${stats.bestCount}</strong> ${bestWord}</span>`;

  const searchWrap = document.createElement('div');
  searchWrap.className = 'portal-search-wrap';
  searchWrap.insertAdjacentHTML('beforeend', SEARCH_SVG);

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'portal-search-input';
  searchInput.placeholder = t('Search {n} games…', { n: GAMES.length });
  searchInput.setAttribute('aria-label', t('Search {n} games', { n: GAMES.length }));
  searchInput.autocomplete = 'off';
  searchInput.spellcheck = false;
  searchInput.value = searchQuery;

  const searchKbd = document.createElement('kbd');
  searchKbd.className = 'arcade-kbd portal-search-kbd';
  searchKbd.textContent = '/';
  searchKbd.setAttribute('aria-hidden', 'true');

  const searchClearBtn = document.createElement('button');
  searchClearBtn.type = 'button';
  searchClearBtn.className = 'portal-search-clear';
  searchClearBtn.textContent = '×';
  searchClearBtn.setAttribute('aria-label', t('Clear search'));
  searchClearBtn.title = t('Clear search (Esc)');
  searchClearBtn.hidden = true;

  searchWrap.append(searchInput, searchKbd, searchClearBtn);

  const surpriseBtn = document.createElement('button');
  surpriseBtn.type = 'button';
  surpriseBtn.className = 'arcade-btn arcade-btn-sm portal-surprise-btn';
  surpriseBtn.innerHTML = `${SURPRISE_SVG}<span>${t('Surprise Me')}</span>`;
  surpriseBtn.setAttribute('aria-label', t('Surprise Me'));
  surpriseBtn.title = t('Launch a random game (prioritizing unplayed titles)');
  surpriseBtn.addEventListener('click', () => {
    surpriseBtn.blur();
    audio.playClick();
    opts.onPlay(pickSurpriseGameId());
  });

  row1.append(statsPill, searchWrap, surpriseBtn);

  // Row 2: Genre Pills + Grid | By Genre Segmented Toggle
  const row2 = document.createElement('div');
  row2.className = 'portal-toolbar-row';

  const filterBar = document.createElement('div');
  filterBar.className = 'filter-bar';
  filterBar.setAttribute('role', 'tablist');
  filterBar.setAttribute('aria-label', t('Filter games by genre'));

  const viewToggle = document.createElement('div');
  viewToggle.className = 'portal-view-toggle';
  viewToggle.setAttribute('role', 'group');
  viewToggle.setAttribute('aria-label', t('Catalog layout mode'));

  const gridViewBtn = document.createElement('button');
  gridViewBtn.type = 'button';
  gridViewBtn.className = 'portal-view-btn';
  gridViewBtn.textContent = t('Grid');

  const genreViewBtn = document.createElement('button');
  genreViewBtn.type = 'button';
  genreViewBtn.className = 'portal-view-btn';
  genreViewBtn.textContent = t('By Genre');

  viewToggle.append(gridViewBtn, genreViewBtn);
  row2.append(filterBar, viewToggle);
  toolbar.append(row1, row2);

  // Catalog Host (holds either 3-col Grid, By Genre Shelves, or Empty Search Card)
  const catalogHost = document.createElement('div');
  catalogHost.setAttribute('aria-label', t('Game catalog'));

  const isViewToggleDisabled = (): boolean =>
    activeFilter !== 'All' || searchQuery.trim().length > 0;

  // Last played games, above the full catalogue only
  const continueRow = document.createElement('section');
  continueRow.className = 'continue-row';
  continueRow.setAttribute('aria-label', t('Continue playing'));
  const recentGames = storage
    .getRecentGameIds()
    .map((id) => GAMES.find((g) => g.id === id))
    .filter((g) => g !== undefined)
    .slice(0, CONTINUE_COUNT)
    .map(localizeGame);
  if (recentGames.length > 0) {
    const heading = document.createElement('h2');
    heading.className = 'continue-title';
    heading.textContent = t('Continue');
    const list = document.createElement('div');
    list.className = 'continue-list';
    for (const meta of recentGames) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'continue-card';
      item.style.setProperty('--card-accent', meta.accentColor);
      item.setAttribute('aria-label', t('Continue {game}', { game: meta.title }));

      const thumb = document.createElement('span');
      thumb.className = 'continue-thumb';
      thumb.innerHTML = meta.thumbnailSvg;
      const text = document.createElement('span');
      text.className = 'continue-text';
      const name = document.createElement('strong');
      name.textContent = meta.title;
      const best = document.createElement('span');
      const bestScore = storage.getBest(meta.id);
      best.textContent =
        bestScore === null
          ? t(meta.genre)
          : t('Best {score}', { score: formatBestWithUnit(meta, bestScore) });
      text.append(name, best);

      item.append(thumb, text);
      item.addEventListener('click', () => {
        item.blur();
        audio.playClick();
        opts.onPlay(meta.id);
      });
      list.append(item);
    }
    continueRow.append(heading, list);
  }

  const syncSearchUI = (): void => {
    const hasQuery = searchQuery.length > 0;
    searchKbd.hidden = hasQuery;
    searchClearBtn.hidden = !hasQuery;
  };

  const syncViewToggle = (): void => {
    const disabled = isViewToggleDisabled();
    const effectiveMode: ViewMode = disabled ? 'grid' : viewPref;

    viewToggle.classList.toggle('is-disabled', disabled);
    gridViewBtn.disabled = disabled;
    genreViewBtn.disabled = disabled;

    gridViewBtn.classList.toggle('is-active', effectiveMode === 'grid');
    genreViewBtn.classList.toggle('is-active', effectiveMode === 'genre');
    gridViewBtn.setAttribute('aria-pressed', String(effectiveMode === 'grid'));
    genreViewBtn.setAttribute('aria-pressed', String(effectiveMode === 'genre'));
  };

  const buildGameCard = (game: GameMeta): HTMLElement => {
    const meta = localizeGame(game);
    const card = document.createElement('article');
    card.className = 'game-card';
    card.style.setProperty('--card-accent', meta.accentColor);
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', t('Play {game}', { game: meta.title }));

    const thumb = document.createElement('div');
    thumb.className = 'game-card-thumb';
    thumb.innerHTML = meta.thumbnailSvg;

    if (meta.sessionLength) {
      const sessionTag = document.createElement('span');
      sessionTag.className = 'game-card-session';
      sessionTag.textContent = meta.sessionLength;
      thumb.append(sessionTag);
    }

    const genreTag = document.createElement('span');
    genreTag.className = 'game-card-genre';
    genreTag.textContent = t(meta.genre);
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
    const bestScore = bestText(meta);
    bestWrap.className = `game-card-best${bestScore === null ? ' is-empty' : meta.describeBest ? ' is-wide' : ''}`;

    const bestLabel = document.createElement('span');
    bestLabel.className = 'game-card-best-label';
    bestLabel.textContent = t('BEST');

    const bestValue = document.createElement('span');
    bestValue.className = 'game-card-best-value';
    bestValue.textContent = bestScore ?? '—';

    bestWrap.append(bestLabel, bestValue);

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'arcade-btn arcade-btn-primary arcade-btn-sm';
    playBtn.textContent = t('Play →');
    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      playBtn.blur();
      audio.playClick();
      opts.onPlay(meta.id);
    });

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'favourite-btn';
    starBtn.innerHTML = STAR_SVG;
    const syncStar = (): void => {
      const on = favourites.has(meta.id);
      starBtn.setAttribute('aria-pressed', String(on));
      starBtn.setAttribute('aria-label', t('Favourite {game}', { game: meta.title }));
      starBtn.title = t(on ? 'Remove from favourites' : 'Add to favourites');
    };
    syncStar();
    starBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      storage.toggleFavourite(meta.id);
      favourites = new Set(storage.getFavourites());
      audio.playClick();
      syncStar();
      if (activeFilter === 'Favourites') {
        if (favourites.size === 0) activeFilter = 'All';
        syncViewToggle();
        renderCatalog();
      }
      renderFilters();
    });

    footer.append(bestWrap, starBtn, playBtn);
    body.append(title, tagline, footer);
    card.append(thumb, body);

    card.addEventListener('click', () => {
      audio.playClick();
      opts.onPlay(meta.id);
    });

    card.addEventListener('keydown', (e) => {
      // The buttons inside the card handle their own keys
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        audio.playClick();
        opts.onPlay(meta.id);
      }
    });

    return card;
  };

  const renderFilters = (): void => {
    filterBar.replaceChildren();
    for (const filter of FILTERS) {
      const count = gamesIn(filter).length;
      if (count === 0) continue;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `filter-pill${activeFilter === filter ? ' is-active' : ''}`;
      pill.setAttribute('role', 'tab');
      pill.setAttribute('aria-selected', String(activeFilter === filter));
      pill.textContent = `${t(filter)} (${count})`;
      pill.addEventListener('click', () => {
        pill.blur();
        activeFilter = filter;
        audio.playClick();
        renderFilters();
        syncViewToggle();
        renderCatalog();
      });
      filterBar.append(pill);
    }
    // On phones the bar scrolls sideways
    const active = filterBar.querySelector<HTMLElement>('.is-active');
    if (active) {
      filterBar.scrollLeft =
        active.offsetLeft - filterBar.offsetLeft - (filterBar.clientWidth - active.offsetWidth) / 2;
    }
  };

  const clearSearch = (shouldBlur = false): void => {
    searchQuery = '';
    searchInput.value = '';
    syncSearchUI();
    syncViewToggle();
    renderCatalog();
    if (shouldBlur) {
      searchInput.blur();
    }
  };

  const renderCatalog = (): void => {
    catalogHost.replaceChildren();
    const trimmed = searchQuery.trim();
    const baseList = gamesIn(activeFilter);
    continueRow.hidden = recentGames.length === 0 || activeFilter !== 'All' || trimmed !== '';
    const list = trimmed ? baseList.filter((g) => matchesSearch(g, trimmed)) : baseList;

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'portal-empty-state';

      const emptyTitle = document.createElement('h2');
      emptyTitle.className = 'portal-empty-title';
      emptyTitle.textContent = t('No games match "{query}"', { query: trimmed });

      const emptyDesc = document.createElement('p');
      emptyDesc.className = 'portal-empty-desc';
      emptyDesc.textContent =
        t('Try another title, genre, or keyword — or jump straight into a random game.');

      const actions = document.createElement('div');
      actions.className = 'portal-empty-actions';

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'arcade-btn arcade-btn-primary arcade-btn-sm';
      clearBtn.textContent = t('Clear search');
      clearBtn.addEventListener('click', () => {
        clearBtn.blur();
        audio.playClick();
        clearSearch(false);
      });

      const emptySurpriseBtn = document.createElement('button');
      emptySurpriseBtn.type = 'button';
      emptySurpriseBtn.className = 'arcade-btn arcade-btn-sm';
      emptySurpriseBtn.textContent = t('Surprise Me');
      emptySurpriseBtn.addEventListener('click', () => {
        emptySurpriseBtn.blur();
        audio.playClick();
        opts.onPlay(pickSurpriseGameId());
      });

      actions.append(clearBtn, emptySurpriseBtn);
      empty.append(emptyTitle, emptyDesc, actions);
      catalogHost.append(empty);
      return;
    }

    const effectiveMode: ViewMode = isViewToggleDisabled() ? 'grid' : viewPref;

    if (effectiveMode === 'genre') {
      const shelves = document.createElement('div');
      shelves.className = 'catalog-shelves';

      for (const genre of CANONICAL_GENRES) {
        const items = list.filter((g) => g.genre === genre);
        if (items.length === 0) continue;

        const shelf = document.createElement('section');
        shelf.className = 'genre-shelf';
        shelf.setAttribute('aria-label', t('{genre} games', { genre: t(genre) }));

        const shelfHeader = document.createElement('div');
        shelfHeader.className = 'genre-shelf-header';

        const shelfTitle = document.createElement('h2');
        shelfTitle.className = 'genre-shelf-title';
        shelfTitle.textContent = t(genre);

        const shelfCount = document.createElement('span');
        shelfCount.className = 'genre-shelf-count';
        shelfCount.textContent = String(items.length);

        const shelfRule = document.createElement('span');
        shelfRule.className = 'genre-shelf-rule';
        shelfRule.setAttribute('aria-hidden', 'true');

        shelfHeader.append(shelfTitle, shelfCount, shelfRule);

        const shelfGrid = document.createElement('div');
        shelfGrid.className = 'catalog-grid';
        for (const meta of items) {
          shelfGrid.append(buildGameCard(meta));
        }

        shelf.append(shelfHeader, shelfGrid);
        shelves.append(shelf);
      }

      catalogHost.append(shelves);
      return;
    }

    const grid = document.createElement('section');
    grid.className = 'catalog-grid';
    for (const meta of list) {
      grid.append(buildGameCard(meta));
    }
    catalogHost.append(grid);
  };

  // Search & View Toggle Wiring
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    if (searchQuery.trim().length > 0 && activeFilter !== 'All') {
      activeFilter = 'All';
      renderFilters();
    }
    syncSearchUI();
    syncViewToggle();
    renderCatalog();
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      clearSearch(true);
    }
  });

  searchClearBtn.addEventListener('click', () => {
    audio.playClick();
    clearSearch(false);
    searchInput.focus();
  });

  gridViewBtn.addEventListener('click', () => {
    gridViewBtn.blur();
    if (isViewToggleDisabled() || viewPref === 'grid') return;
    viewPref = 'grid';
    storage.setPref('catalogView', viewPref);
    audio.playClick();
    syncViewToggle();
    renderCatalog();
  });

  genreViewBtn.addEventListener('click', () => {
    genreViewBtn.blur();
    if (isViewToggleDisabled() || viewPref === 'genre') return;
    viewPref = 'genre';
    storage.setPref('catalogView', viewPref);
    audio.playClick();
    syncViewToggle();
    renderCatalog();
  });

  const onWindowKeyDown = (e: KeyboardEvent): void => {
    if (opts.isLocked?.()) return;
    if (
      e.key === '/' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !isEditableElement(e.target)
    ) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  };
  window.addEventListener('keydown', onWindowKeyDown);

  main.append(toolbar, continueRow, catalogHost);

  const footer = document.createElement('footer');
  footer.className = 'portal-footer';
  footer.innerHTML =
    `<span>${t('Zero external requests · Runs 100% locally in your browser')}</span><span>${t('Scores & saves stored privately on this device')}</span>`;

  shell.append(header, main, footer);
  root.replaceChildren(shell);
  renderFilters();
  syncSearchUI();
  syncViewToggle();
  renderCatalog();
  // offsetTop, because getBoundingClientRect would include the opening animation's movement
  const listTop = (): number => catalogHost.offsetTop;
  window.scrollTo(
    0,
    place.listOffset === null ? place.scrollY : listTop() + place.listOffset
  );

  const unsubTheme = themeManager.onChange(syncControlLabels);
  const unsubAudio = audio.onChange(syncControlLabels);

  return () => {
    place.filter = activeFilter;
    place.search = searchQuery;
    place.scrollY = window.scrollY;
    const offset = window.scrollY - listTop();
    place.listOffset = offset > -header.offsetHeight ? offset : null;
    window.removeEventListener('keydown', onWindowKeyDown);
    unsubTheme();
    unsubAudio();
  };
}
