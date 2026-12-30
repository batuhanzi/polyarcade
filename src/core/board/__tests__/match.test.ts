import { describe, expect, it } from 'vitest';
import { matchSummary, readEarlier, scoreMatch, type GameResult } from '../match';

describe('best of three', () => {
  it.each<[GameResult[], boolean, GameResult]>([
    [[], false, 0],
    [[1], false, 1],
    [[1, 1], true, 1],
    [[-1, -1], true, -1],
    [[1, -1], false, 0],
    [[1, -1, -1], true, -1],
    [[1, 0], false, 1],
    [[1, 0, 0], true, 1],
    [[1, 0, -1], true, 0],
    [[0, 0], false, 0],
    [[0, 0, 1], true, 1],
    [[0, 0, 0], true, 0],
  ])('after %j: over %s, leader %i', (results, over, leader) => {
    expect(scoreMatch(results)).toMatchObject({ over, leader, played: results.length });
  });

  it('reads saved results, and refuses damaged ones', () => {
    expect(readEarlier(undefined)).toBeNull();
    expect(readEarlier([])).toEqual([]);
    expect(readEarlier([1, 0])).toEqual([1, 0]);
    for (const bad of ['x', 3, {}, [2], ['1'], [1, 1], [0, 0, 0]]) {
      expect(readEarlier(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it('names the game, then the match', () => {
    expect(matchSummary(scoreMatch([1]), 1)).toEqual({
      title: 'You win game 1!',
      text: 'Match score: you 1, computer 0.',
    });
    expect(matchSummary(scoreMatch([1, 0]), 0)).toEqual({
      title: 'Game 2 is a draw',
      text: 'Match score: you 1, computer 0. A draw counts for nobody.',
    });
    // The last game alone does not name the winner
    expect(matchSummary(scoreMatch([1, 0, 0]), 0).title).toBe('You win the match!');
    expect(matchSummary(scoreMatch([-1, 0, 1]), 1).title).toBe('The match is a draw');
    expect(matchSummary(scoreMatch([-1, -1]), -1).title).toBe('The computer wins the match');
  });
});
