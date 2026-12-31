import { GAMES } from './registry';
import { storage } from './storage';
import type { t } from './texts';

type Text = Parameters<typeof t>[0];

export interface NewsItem {
  /** The day it went live, as YYYY-MM-DD */
  readonly date: string;
  /** Left out for news about the whole arcade */
  readonly game?: string;
  readonly kind: 'new' | 'update';
  /** What is new, in one short sentence for players */
  readonly text: Text;
  /** An update worth a place in the banner */
  readonly big?: boolean;
}

/** Newest first. Add a line for every new game and every change a player would notice. */
export const NEWS: readonly NewsItem[] = [
  {
    date: '2026-12-31',
    kind: 'update',
    text: 'A real homepage: a banner, new and updated games, and this list.',
  },
  {
    date: '2026-12-31',
    game: 'car-park',
    kind: 'new',
    text: '60 levels of parking with a van, a trailer, traffic and ice.',
  },
  { date: '2026-12-31', kind: 'update', text: 'The whole arcade in Turkish. Switch with TR / EN at the top.' },
  {
    date: '2026-12-30',
    game: 'orbit-swarm',
    kind: 'update',
    big: true,
    text: 'Weapons now evolve, and you can swap your upgrade cards once per run.',
  },
  {
    date: '2026-12-30',
    game: 'polyhand',
    kind: 'update',
    big: true,
    text: 'Boss rounds with their own rules, and a viewer for your deck.',
  },
  { date: '2026-12-30', game: 'node-flow', kind: 'update', text: 'Small contracts that ask for a different network.' },
  { date: '2026-12-30', game: 'micro-ledger', kind: 'update', text: 'A permanent shop, paid with Seals from every reset.' },
  { date: '2026-12-30', game: 'orbit-miner', kind: 'update', text: 'Every sector from the second on has its own twist.' },
  { date: '2026-12-30', game: 'vector-putt', kind: 'update', text: 'Practise any hole, with a best score for each.' },
  {
    date: '2026-12-30',
    game: 'gravity-flip',
    kind: 'update',
    text: 'Practise any chamber you have reached, with a best time for each.',
  },
  { date: '2026-12-30', game: 'chess', kind: 'update', text: 'Take back moves, resign, and see your record for each level.' },
  { date: '2026-12-30', game: 'reversi', kind: 'update', text: 'Best of three, and a preview of the discs a move turns.' },
  { date: '2026-12-30', game: 'four-drop', kind: 'update', text: 'Best of three matches.' },
  { date: '2026-12-30', game: 'flag-guess', kind: 'update', text: 'Practise the flags you missed.' },
  { date: '2026-12-29', game: 'flag-guess', kind: 'new', text: 'Name the flags of 195 countries, or find the flag for a name.' },
  { date: '2026-12-29', game: 'four-drop', kind: 'new', text: 'Four in a row against 5 computer levels.' },
  { date: '2026-12-29', game: 'reversi', kind: 'new', text: 'Trap and flip discs against 5 computer levels.' },
  { date: '2026-12-29', game: 'chess', kind: 'new', text: 'Chess against 5 computer levels, with a move list and review.' },
];

const DAY_MS = 86_400_000;
/** How long a label stays on a game that is not opened */
const LABEL_DAYS = 28;
/** How long the banner announces a game or an update */
const BANNER_DAYS = 60;
const BANNER_EACH = 2;
const SEEN_PREF = 'newsSeen';

const ageDays = (item: NewsItem, now: Date): number =>
  (now.getTime() - Date.parse(`${item.date}T00:00:00`)) / DAY_MS;

export type NewsLabel = 'new' | 'update';

/**
 * The label of a game, or null. "New" is for a game never played and "Updated" for one that is
 * known already: someone who has not played it does not care what changed.
 */
export function newsLabel(
  gameId: string,
  opts: { played: boolean; seen: string | undefined; now: Date },
  news: readonly NewsItem[] = NEWS
): { label: NewsLabel; item: NewsItem } | null {
  const kind: NewsLabel = opts.played ? 'update' : 'new';
  const item = news.find((n) => n.game === gameId && n.kind === kind);
  if (!item || ageDays(item, opts.now) >= LABEL_DAYS) return null;
  return opts.seen !== undefined && opts.seen >= item.date ? null : { label: kind, item };
}

/** The latest news of each game, newest first; on the same day, new games come first */
export function latestByGame(limit: number, news: readonly NewsItem[] = NEWS): NewsItem[] {
  const seen = new Set<string>();
  return news
    .filter((n) => n.game !== undefined && !seen.has(n.game) && seen.add(n.game))
    .sort((a, b) => b.date.localeCompare(a.date) || Number(b.kind === 'new') - Number(a.kind === 'new'))
    .slice(0, limit);
}

export interface Slide {
  readonly game: string;
  readonly kind: NewsLabel | 'pick';
  readonly text?: Text;
}

/** The banner: the latest new games, the latest big updates and the pick of the day */
export function bannerSlides(now: Date, news: readonly NewsItem[] = NEWS): Slide[] {
  const slides: Slide[] = [];
  const add = (items: readonly NewsItem[]): void => {
    let left = BANNER_EACH;
    for (const { game, kind, text } of items) {
      if (left === 0) return;
      if (game === undefined || slides.some((s) => s.game === game)) continue;
      slides.push({ game, kind, text });
      left--;
    }
  };
  const fresh = news.filter((n) => ageDays(n, now) < BANNER_DAYS);
  add(fresh.filter((n) => n.kind === 'new'));
  add(fresh.filter((n) => n.kind === 'update' && n.big));

  // The same all day: every game gets its turn, in an order that looks mixed
  const rest = GAMES.filter((g) => !slides.some((s) => s.game === g.id));
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
  const step = [7, 11, 13].find((n) => rest.length % n !== 0) ?? 1;
  slides.push({ game: rest[(day * step) % rest.length].id, kind: 'pick' });
  return slides;
}

function readSeen(): Record<string, string> {
  const raw = storage.getPref<unknown>(SEEN_PREF, {});
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, string>) } : {};
}

export function gameLabel(gameId: string): ReturnType<typeof newsLabel> {
  const played = storage.getBest(gameId) !== null || storage.getRecentGameIds(GAMES.length).includes(gameId);
  return newsLabel(gameId, { played, seen: readSeen()[gameId], now: new Date() });
}

/** The game was opened: its label has done its work */
export function markNewsSeen(gameId: string): void {
  const latest = NEWS.find((n) => n.game === gameId);
  const seen = readSeen();
  if (!latest || seen[gameId] === latest.date) return;
  storage.setPref(SEEN_PREF, { ...seen, [gameId]: latest.date });
}
