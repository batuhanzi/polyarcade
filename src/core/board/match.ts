import { t } from './tr';
/** A finished game from the player's side: won, drawn or lost */
export type GameResult = 1 | 0 | -1;

/**
 * Best of three: two wins take the match, and after three games the most wins do.
 * A drawn game counts for nobody, so a match never needs a fourth game and can itself be drawn.
 */
export interface Match {
  /** Games finished so far */
  played: number;
  you: number;
  computer: number;
  over: boolean;
  /** Who is ahead, or who has won once it is over */
  leader: GameResult;
}

const MAX_GAMES = 3;

export function scoreMatch(results: readonly GameResult[]): Match {
  const you = results.filter((r) => r === 1).length;
  const computer = results.filter((r) => r === -1).length;
  return {
    played: results.length,
    you,
    computer,
    over: you === 2 || computer === 2 || results.length >= MAX_GAMES,
    leader: Math.sign(you - computer) as GameResult,
  };
}

/**
 * Reads the results saved with a game: those of the match's earlier games, or null for a single game.
 * Returns undefined if they are not valid.
 */
export function readEarlier(raw: unknown): GameResult[] | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || !raw.every((r) => r === 1 || r === 0 || r === -1)) return undefined;
  return scoreMatch(raw).over ? undefined : raw;
}

/** Heading and score line for the card after a game of a match */
export function matchSummary(match: Match, result: GameResult): { title: string; text: string } {
  const { played, you, computer, over, leader } = match;
  const score = t('Match score: you {you}, computer {computer}.', { you, computer });
  if (over) {
    const title = { 1: t('You win the match!'), 0: t('The match is a draw'), [-1]: t('The computer wins the match') }[leader];
    return { title, text: score };
  }
  const title = { 1: t('You win game {n}!', { n: played }), 0: t('Game {n} is a draw', { n: played }), [-1]: t('The computer wins game {n}', { n: played }) }[result];
  return { title, text: result === 0 ? `${score} ${t('A draw counts for nobody.')}` : score };
}
