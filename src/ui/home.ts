import { audio } from '../core/audio';
import { getLang } from '../core/i18n';
import { bannerSlides, gameLabel, latestByGame, NEWS, type NewsLabel, type Slide } from '../core/news';
import { getGameById, localizeGame } from '../core/registry';
import { storage } from '../core/storage';
import { t } from '../core/texts';
import type { GameMeta } from '../core/types';
import { bestText } from './best';

const CONTINUE_COUNT = 4;
const NEWS_COUNT = 10;
/** Seconds a banner slide stays */
const SLIDE_SECONDS = 7;

const LABEL_TEXT = { new: 'New', update: 'Updated', pick: 'Pick of the day' } as const;

export interface HomeOptions {
  onPlay: (gameId: string) => void;
  isLocked: () => boolean;
}

export interface Home {
  readonly el: HTMLElement;
  /** Builds the favourites row again after a star was pressed */
  syncFavourites: () => void;
  destroy: () => void;
}

/** The slide to come back to after a game. Forgotten on reload. */
let lastSlide = 0;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

const button = (className: string, text: string, label: string, onClick: () => void): HTMLButtonElement => {
  const btn = el('button', className, text);
  btn.type = 'button';
  if (label) btn.setAttribute('aria-label', label);
  btn.addEventListener('click', () => {
    btn.blur();
    audio.playClick();
    onClick();
  });
  return btn;
};

export function newsChip(kind: Slide['kind']): HTMLElement {
  return el('span', `news-chip is-${kind}`, t(LABEL_TEXT[kind]));
}

const findGame = (id: string): GameMeta | undefined => {
  const meta = getGameById(id);
  return meta && localizeGame(meta);
};

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function gameTile(
  meta: GameMeta,
  label: string,
  line: string,
  onPlay: (id: string) => void,
  chip?: NewsLabel
): HTMLElement {
  const tile = button('continue-card', '', label, () => onPlay(meta.id));
  tile.style.setProperty('--card-accent', meta.accentColor);
  const thumb = el('span', 'continue-thumb');
  thumb.innerHTML = meta.thumbnailSvg;
  const text = el('span', 'continue-text');
  const top = el('span', 'continue-name');
  top.append(el('strong', '', meta.title));
  if (chip) top.append(newsChip(chip));
  text.append(top, el('span', 'continue-line', line));
  tile.append(thumb, text);
  return tile;
}

/** A heading and tiles in one line. Arrows appear when they do not all fit; a finger just swipes. */
function buildRow(title: string, regionLabel: string, extra?: HTMLElement): {
  row: HTMLElement;
  fill: (tiles: readonly HTMLElement[]) => void;
  sync: () => void;
} {
  const row = el('section', 'home-row');
  row.setAttribute('aria-label', regionLabel);
  const list = el('div', 'home-row-list');
  const scroll = (dir: number): void =>
    list.scrollBy({ left: dir * list.clientWidth * 0.85, behavior: reducedMotion() ? 'auto' : 'smooth' });
  const back = button('row-arrow', '‹', t('Scroll back'), () => scroll(-1));
  const on = button('row-arrow', '›', t('Scroll on'), () => scroll(1));
  const arrows = el('span', 'row-arrows');
  arrows.append(back, on);
  const head = el('div', 'home-row-head');
  head.append(el('h2', 'home-row-title', title));
  if (extra) head.append(extra);
  head.append(arrows);
  row.append(head, list);

  const sync = (): void => {
    const room = list.scrollWidth - list.clientWidth;
    arrows.hidden = room <= 1;
    back.disabled = list.scrollLeft <= 1;
    on.disabled = list.scrollLeft >= room - 1;
  };
  list.addEventListener('scroll', sync, { passive: true });
  return {
    row,
    sync,
    fill: (tiles) => {
      list.replaceChildren(...tiles);
      row.hidden = tiles.length === 0;
      sync();
    },
  };
}

function buildBanner(opts: HomeOptions): { banner: HTMLElement; start: () => void; stop: () => void } {
  const slides = bannerSlides(new Date());
  const banner = el('section', 'banner');
  banner.setAttribute('aria-label', t('Highlights'));
  const track = el('div', 'banner-track');
  const nodes = slides.map((slide, i) => {
    const meta = findGame(slide.game)!;
    const node = el('div', 'banner-slide');
    node.style.setProperty('--card-accent', meta.accentColor);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', t('{n} of {total}', { n: i + 1, total: slides.length }));
    const text = el('div', 'banner-text');
    text.append(
      newsChip(slide.kind),
      el('h2', 'banner-title', meta.title),
      el('p', 'banner-line', slide.text ? t(slide.text) : meta.tagline),
      button('arcade-btn arcade-btn-primary', t('Play →'), t('Play now: {game}', { game: meta.title }), () =>
        opts.onPlay(meta.id)
      )
    );
    const art = el('div', 'banner-art');
    art.innerHTML = meta.thumbnailSvg;
    art.setAttribute('aria-hidden', 'true');
    node.append(text, art);
    return node;
  });
  track.append(...nodes);

  let current = Math.min(lastSlide, slides.length - 1);
  let seconds = 0;
  /** The player has taken over: no more changes by itself */
  let byHand = false;
  let timer = 0;

  const dots = slides.map((slide, i) =>
    button('banner-dot', '', findGame(slide.game)!.title, () => {
      byHand = true;
      go(i);
    })
  );
  const syncCurrent = (): void => {
    nodes.forEach((node, i) => {
      node.classList.toggle('is-active', i === current);
      node.inert = i !== current;
    });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === current)));
    lastSlide = current;
  };
  const go = (to: number, instantly = false): void => {
    current = (to + slides.length) % slides.length;
    seconds = 0;
    syncCurrent();
    track.scrollTo({
      left: nodes[current].offsetLeft,
      behavior: instantly || reducedMotion() ? 'auto' : 'smooth',
    });
  };
  const goByHand = (dir: number): void => {
    byHand = true;
    go(current + dir);
  };

  // A swipe moves the track itself: follow it once it comes to rest
  let settle = 0;
  track.addEventListener(
    'scroll',
    () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        const at = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        if (at !== current && nodes[at]) {
          current = at;
          syncCurrent();
        }
      }, 140);
    },
    { passive: true }
  );
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') byHand = true;
  });
  // Keep the slide in place when the width changes
  const resize = new ResizeObserver(() => track.scrollTo({ left: nodes[current].offsetLeft, behavior: 'auto' }));

  const nav = el('div', 'banner-nav');
  nav.append(...dots);
  banner.append(
    track,
    button('banner-arrow is-back', '‹', t('Previous slide'), () => goByHand(-1)),
    button('banner-arrow is-on', '›', t('Next slide'), () => goByHand(1)),
    nav
  );
  syncCurrent();

  return {
    banner,
    start: () => {
      go(current, true);
      resize.observe(track);
      timer = window.setInterval(() => {
        const busy =
          byHand ||
          reducedMotion() ||
          opts.isLocked() ||
          !banner.offsetParent ||
          banner.matches(':hover') ||
          banner.contains(document.activeElement);
        seconds = busy ? 0 : seconds + 1;
        if (seconds >= SLIDE_SECONDS) go(current + 1);
      }, 1000);
    },
    stop: () => {
      window.clearInterval(timer);
      window.clearTimeout(settle);
      resize.disconnect();
    },
  };
}

/** Every change with its date, newest first. Returns a function that closes it. */
export function openNews(host: HTMLElement, onPlay: (id: string) => void, onClose: () => void): () => void {
  const overlay = el('div', 'arcade-overlay news-overlay');
  const modal = el('div', 'arcade-modal news-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', t("What's New"));
  const list = el('div', 'news-list');
  const dateText = new Intl.DateTimeFormat(getLang() === 'tr' ? 'tr-TR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  let day = '';
  for (const item of NEWS) {
    if (item.date !== day) {
      day = item.date;
      list.append(el('h3', 'news-date', dateText.format(new Date(`${day}T00:00:00`))));
    }
    const meta = item.game === undefined ? undefined : findGame(item.game);
    const line = meta
      ? button('news-item', '', '', () => {
          close();
          onPlay(meta.id);
        })
      : el('div', 'news-item');
    const top = el('span', 'news-item-top');
    top.append(el('strong', '', meta?.title ?? 'PolyArcade'), newsChip(item.kind));
    line.append(top, el('span', 'news-item-text', t(item.text)));
    list.append(line);
  }

  const others = [...host.children].filter((node): node is HTMLElement => node instanceof HTMLElement);
  const close = (): void => {
    if (!overlay.isConnected) return;
    overlay.remove();
    for (const node of others) node.inert = false;
    document.documentElement.classList.remove('has-dialog');
    onClose();
  };
  const closeBtn = button('arcade-btn arcade-btn-primary', t('Close'), '', close);
  const actions = el('div', 'arcade-modal-actions');
  actions.append(closeBtn);
  modal.append(el('h2', '', t("What's New")), list, actions);
  overlay.append(modal);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  for (const node of others) node.inert = true;
  document.documentElement.classList.add('has-dialog');
  host.append(overlay);
  closeBtn.focus({ preventScroll: true });
  return close;
}

/** The part of the games page above the full list: banner, Continue, new and updated, favourites */
export function buildHome(opts: HomeOptions & { onNews: () => void }): Home {
  const root = el('div', 'home');
  const { banner, start, stop } = buildBanner(opts);

  const played = buildRow(t('Continue'), t('Continue playing'));
  const news = buildRow(
    t('New and Updated'),
    t('New and updated games'),
    button('home-row-more', t("What's New"), '', opts.onNews)
  );
  const starred = buildRow(t('Favourites'), t('Favourite games'));
  const rows = [played, news, starred];
  root.append(banner, ...rows.map((r) => r.row));

  const bestLine = (meta: GameMeta): string => {
    const best = bestText(meta);
    return best === null ? t(meta.genre) : t('Best {score}', { score: best });
  };
  const known = (ids: readonly string[]): GameMeta[] => ids.map(findGame).filter((g) => g !== undefined);

  const syncFavourites = (): void =>
    starred.fill(
      known(storage.getFavourites()).map((g) =>
        gameTile(g, t('Open {game}', { game: g.title }), bestLine(g), opts.onPlay)
      )
    );
  played.fill(
    known(storage.getRecentGameIds())
      .slice(0, CONTINUE_COUNT)
      .map((g) => gameTile(g, t('Continue {game}', { game: g.title }), bestLine(g), opts.onPlay))
  );
  news.fill(
    latestByGame(NEWS_COUNT).flatMap((item) => {
      const meta = findGame(item.game!);
      if (!meta) return [];
      const line = t(item.text);
      const label = `${t(LABEL_TEXT[item.kind])}: ${meta.title}. ${line}`;
      return [gameTile(meta, label, line, opts.onPlay, gameLabel(meta.id)?.label)];
    })
  );
  news.row.classList.add('is-news');
  syncFavourites();

  const syncRows = (): void => rows.forEach((r) => r.sync());
  // Runs once when shown, and whenever the width changes
  const resize = new ResizeObserver(syncRows);
  resize.observe(root);
  queueMicrotask(start);

  return {
    el: root,
    syncFavourites,
    destroy: () => {
      stop();
      resize.disconnect();
    },
  };
}
