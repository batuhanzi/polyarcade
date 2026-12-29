import {
  BOARD_SIZE,
  CARD_ROSTER,
  GAUNTLET_MATCHES,
  HAND_SIZE,
  TOTAL_GAUNTLET_MATCHES,
  type BoardCell,
  type DuelCard,
  type Owner,
} from './duel-engine';

/** Version 1 matches had other hands and opening moves */
const SAVE_VERSION = 2;

/** The settled state of a gauntlet: never mid-flip, and `turn` is derived, not stored. */
export interface GauntletProgress {
  matchNumber: number;
  gauntletScore: number;
  matchesWon: number;
  beatBest: boolean;
  /** This match is already scored; continue with the next one */
  matchDone: boolean;
  board: (BoardCell | null)[];
  playerHand: DuelCard[];
  aiHand: DuelCard[];
  playerSpecialTriggers: number;
  playerComboFlips: number;
}

export interface SavedGauntlet {
  v: number;
  matchNumber: number;
  gauntletScore: number;
  matchesWon: number;
  beatBest: boolean;
  matchDone: boolean;
  board: ([string, Owner] | null)[];
  playerHand: string[];
  aiHand: string[];
  playerSpecialTriggers: number;
  playerComboFlips: number;
}

export function serializeGauntlet(p: GauntletProgress): SavedGauntlet {
  return {
    ...p,
    v: SAVE_VERSION,
    board: p.board.map((cell) => (cell ? [cell.card.id, cell.owner] : null)),
    playerHand: p.playerHand.map((c) => c.id),
    aiHand: p.aiHand.map((c) => c.id),
  };
}

/** Whose move it is follows from how many cards have been placed. */
export function getTurn(matchNumber: number, board: readonly (BoardCell | null)[]): Owner {
  const first = GAUNTLET_MATCHES[matchNumber - 1].firstTurn;
  const placed = board.filter((cell) => cell !== null).length;
  if (placed % 2 === 0) return first;
  return first === 'player' ? 'ai' : 'player';
}

/** Keeps the score of a version 1 gauntlet, and deals the match it stopped in again. */
export function upgradeSave(raw: unknown): { matchNumber: number; gauntletScore: number; matchesWon: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, matchNumber, matchDone, gauntletScore, matchesWon } = raw as Partial<SavedGauntlet>;
  const next = Number(matchNumber) + (matchDone === true ? 1 : 0);
  const isCount = (n: unknown, max: number): n is number =>
    Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= max;
  if (v !== 1 || !isCount(next, TOTAL_GAUNTLET_MATCHES) || next < 1) return null;
  if (!isCount(gauntletScore, 1e9) || !isCount(matchesWon, next - 1)) return null;
  return { matchNumber: next, gauntletScore, matchesWon };
}

/** Returns null for anything that could not have come from a real gauntlet. */
export function parseGauntlet(raw: unknown): GauntletProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Record<keyof SavedGauntlet, unknown>>;
  if (s.v !== SAVE_VERSION) return null;

  const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!isCount(s.matchNumber) || s.matchNumber < 1 || s.matchNumber > TOTAL_GAUNTLET_MATCHES) {
    return null;
  }
  if (
    !isCount(s.gauntletScore) ||
    !isCount(s.matchesWon) ||
    s.matchesWon > s.matchNumber ||
    !isCount(s.playerSpecialTriggers) ||
    !isCount(s.playerComboFlips)
  ) {
    return null;
  }
  if (!Array.isArray(s.board) || s.board.length !== BOARD_SIZE) return null;
  if (!Array.isArray(s.playerHand) || !Array.isArray(s.aiHand)) return null;

  // Dealt ids look like "m2-p-0-t1-lance"; the owner letter is who was dealt the card
  const seen = new Set<string>();
  const dealt = { p: 0, a: 0 };
  const readCard = (id: unknown, hand?: 'p' | 'a'): DuelCard | null => {
    if (typeof id !== 'string' || seen.has(id)) return null;
    const m = /^m(\d)-([pa])-[0-4]-(.+)$/.exec(id);
    if (!m || Number(m[1]) !== s.matchNumber || (hand && m[2] !== hand)) return null;
    const template = CARD_ROSTER.find((c) => c.id === m[3]);
    if (!template) return null;
    seen.add(id);
    dealt[m[2] as 'p' | 'a'] += 1;
    return { ...template, id };
  };

  const board: (BoardCell | null)[] = [];
  for (const cell of s.board as unknown[]) {
    if (cell === null) {
      board.push(null);
      continue;
    }
    if (!Array.isArray(cell) || (cell[1] !== 'player' && cell[1] !== 'ai')) return null;
    const card = readCard(cell[0]);
    if (!card) return null;
    board.push({ card, owner: cell[1] });
  }
  const playerHand = s.playerHand.map((id) => readCard(id, 'p'));
  const aiHand = s.aiHand.map((id) => readCard(id, 'a'));
  if (playerHand.includes(null) || aiHand.includes(null)) return null;
  if (dealt.p !== HAND_SIZE || dealt.a !== HAND_SIZE) return null;

  // Players alternate, so the hands must match the number of cards placed
  const placed = board.filter((cell) => cell !== null).length;
  const playerFirst = GAUNTLET_MATCHES[s.matchNumber - 1].firstTurn === 'player';
  const playerPlaced = playerFirst ? Math.ceil(placed / 2) : Math.floor(placed / 2);
  if (playerHand.length !== HAND_SIZE - playerPlaced) return null;

  return {
    matchNumber: s.matchNumber,
    gauntletScore: s.gauntletScore,
    matchesWon: s.matchesWon,
    beatBest: s.beatBest === true,
    matchDone: s.matchDone === true,
    board,
    playerHand: playerHand as DuelCard[],
    aiHand: aiHand as DuelCard[],
    playerSpecialTriggers: s.playerSpecialTriggers,
    playerComboFlips: s.playerComboFlips,
  };
}
