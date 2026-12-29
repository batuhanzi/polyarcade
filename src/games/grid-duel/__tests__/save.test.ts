import { describe, expect, it } from 'vitest';
import { createEmptyBoard, dealMatchHands } from '../duel-engine';
import { getTurn, parseGauntlet, serializeGauntlet, upgradeSave, type GauntletProgress } from '../save';

/** A match in progress with `placed` cards down, each side playing in turn. */
function progress(matchNumber: number, placed: number): GauntletProgress {
  const { config, playerHand, aiHand } = dealMatchHands(matchNumber);
  const board = createEmptyBoard();
  let turn = config.firstTurn;
  for (let i = 0; i < placed; i++) {
    const card = (turn === 'player' ? playerHand : aiHand).shift()!;
    board[i] = { card, owner: i % 3 === 0 ? 'ai' : 'player' };
    turn = turn === 'player' ? 'ai' : 'player';
  }
  return {
    matchNumber,
    gauntletScore: 640,
    matchesWon: 1,
    beatBest: true,
    matchDone: false,
    board,
    playerHand,
    aiHand,
    playerSpecialTriggers: 2,
    playerComboFlips: 1,
  };
}

const throughStorage = (p: GauntletProgress): unknown =>
  JSON.parse(JSON.stringify(serializeGauntlet(p)));

describe('Grid Duel gauntlet save', () => {
  it('round-trips every match at every point in the match', () => {
    for (let match = 1; match <= 5; match++) {
      for (let placed = 0; placed <= 9; placed++) {
        const p = progress(match, placed);
        expect(parseGauntlet(throughStorage(p))).toEqual(p);
      }
    }
  });

  it('derives whose turn it is', () => {
    for (let match = 1; match <= 5; match++) {
      const first = dealMatchHands(match).config.firstTurn;
      expect(getTurn(match, progress(match, 0).board)).toBe(first);
      expect(getTurn(match, progress(match, 1).board)).not.toBe(first);
      expect(getTurn(match, progress(match, 2).board)).toBe(first);
    }
  });

  it('rejects missing, corrupt or impossible saves', () => {
    const good = throughStorage(progress(2, 3)) as Record<string, unknown>;
    const hand = good.playerHand as string[];
    const bad: unknown[] = [
      null,
      'x',
      {},
      { ...good, v: 99 },
      { ...good, matchNumber: 6 },
      { ...good, matchNumber: 'abc' },
      { ...good, gauntletScore: -5 },
      { ...good, gauntletScore: null },
      { ...good, board: [] },
      { ...good, playerHand: hand.slice(1) },
      { ...good, playerHand: [hand[0], ...hand.slice(0, -1)] },
      { ...good, playerHand: ['m2-p-0-not-a-card', ...hand.slice(1)] },
    ];
    for (const raw of bad) expect(parseGauntlet(raw)).toBeNull();
  });

  it('carries the score of an older gauntlet over and deals its match again', () => {
    const saved = throughStorage(progress(3, 4)) as Record<string, unknown>;
    const old = { ...saved, v: 1, gauntletScore: 700, matchesWon: 2 };
    expect(parseGauntlet(old)).toBeNull();
    expect(upgradeSave(old)).toEqual({ matchNumber: 3, gauntletScore: 700, matchesWon: 2 });
    expect(upgradeSave({ ...old, matchDone: true })?.matchNumber).toBe(4);
    for (const raw of [null, {}, { ...old, v: 2 }, { ...old, matchNumber: 9 }, { ...old, matchesWon: 5 }]) {
      expect(upgradeSave(raw)).toBeNull();
    }
  });
});
