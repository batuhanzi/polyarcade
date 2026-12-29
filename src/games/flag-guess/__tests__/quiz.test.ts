import { describe, expect, it } from 'vitest';
import { CONFUSED, COUNTRIES, TWINS } from '../countries';
import {
  CHOICES,
  LIVES,
  alikeOf,
  answer,
  countryOf,
  isOver,
  lookalikes,
  makeQuestion,
  makeDeck,
  nextQuestion,
  readSave,
  startRun,
  type Run,
} from '../quiz';

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const wrongChoice = (run: Run): string => run.question.choices.find((c) => c !== run.question.answer)!;

/** Answers every question correctly, visiting each one. */
function playAll(seed: number, visit: (run: Run) => void): Run {
  const rng = seeded(seed);
  const run = startRun('classic', rng);
  for (;;) {
    visit(run);
    answer(run, run.question.answer);
    if (isOver(run)) return run;
    nextQuestion(run, rng);
  }
}

describe('Flag Guess countries', () => {
  it('has 195 different countries, each with its own flag file', () => {
    expect(COUNTRIES).toHaveLength(195);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(195);
    expect(new Set(COUNTRIES.map((c) => c.name)).size).toBe(195);
    const files = Object.keys(import.meta.glob('../flags/*.svg'));
    expect(files).toHaveLength(195);
    for (const c of COUNTRIES) {
      expect(files, c.name).toContain(`../flags/${c.code}.svg`);
      expect(c.tier).toBeGreaterThanOrEqual(1);
      expect(c.tier).toBeLessThanOrEqual(5);
      expect(c.similar.length).toBeGreaterThanOrEqual(7);
      for (const s of c.similar) expect(countryOf(s), `${c.name}: ${s}`).toBeDefined();
      expect(c.similar).not.toContain(c.code);
    }
  });
});

describe('Flag Guess questions', () => {
  it('asks every flag once, starting easy and getting hard within a normal run', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const deck = makeDeck(seeded(seed));
      expect(new Set(deck).size).toBe(195);
      const averageTier = (from: number, to: number): number =>
        deck.slice(from, to).reduce((sum, c) => sum + countryOf(c).tier, 0) / (to - from);
      expect(averageTier(0, 8)).toBeLessThan(1.8);
      expect(averageTier(18, 26)).toBeGreaterThan(2.6);
      expect(averageTier(36, 44)).toBeGreaterThan(3.8);
    }
  });

  it('offers flags that people really mix up', () => {
    for (const code of CONFUSED.flat()) expect(countryOf(code), code).toBeDefined();
    const pairs = 'gb-au no-is nl-ru jp-bd id-pl qa-bh ve-ec au-tv'.split(' ');
    for (const [a, b] of pairs.map((p) => p.split('-'))) {
      for (const [right, wrong] of [[a, b], [b, a]]) {
        const rng = seeded(9);
        let seen = 0;
        for (let i = 0; i < 100; i++) if (makeQuestion(right, 40, rng).choices.includes(wrong)) seen++;
        expect(seen, `${right} with ${wrong}`).toBeGreaterThan(20);
      }
    }
  });

  it('gives four different choices with the answer, and never two flags that look the same', () => {
    for (let seed = 1; seed <= 40; seed++) {
      playAll(seed, ({ question }) => {
        expect(new Set(question.choices).size).toBe(CHOICES);
        expect(question.choices).toContain(question.answer);
        for (const [a, b] of TWINS) {
          expect(question.choices.includes(a) && question.choices.includes(b)).toBe(false);
        }
      });
    }
  });

  it('offers more look-alikes later on', () => {
    playAll(7, ({ index, question }) => {
      const similar = alikeOf(question.answer);
      const alike = question.choices.filter((c) => similar.includes(c)).length;
      expect(alike).toBeGreaterThanOrEqual(Math.min(2, lookalikes(index)));
      if (index < 5) expect(alike).toBe(0);
    });
  });

  it('puts the answer in every position about equally often', () => {
    const at = [0, 0, 0, 0];
    for (let seed = 1; seed <= 10; seed++) {
      playAll(seed, ({ question }) => at[question.choices.indexOf(question.answer)]++);
    }
    for (const n of at) expect(n / 1950).toBeCloseTo(0.25, 1);
  });
});

describe('Flag Guess runs', () => {
  it('ends after three mistakes and counts only right answers', () => {
    const rng = seeded(3);
    const run = startRun('reverse', rng);
    expect(answer(run, run.question.answer)).toBe(true);
    expect(answer(run, wrongChoice(run))).toBeNull(); // one answer per question
    for (let i = 0; i < LIVES; i++) {
      expect(isOver(run)).toBe(false);
      nextQuestion(run, rng);
      expect(answer(run, 'xx')).toBeNull();
      expect(answer(run, wrongChoice(run))).toBe(false);
    }
    expect(run).toMatchObject({ score: 1, lives: 0, index: 3 });
    expect(isOver(run)).toBe(true);
    nextQuestion(run, rng);
    expect(run.index).toBe(3);
  });

  it('ends after the last flag', () => {
    expect(playAll(5, () => {})).toMatchObject({ score: 195, lives: 3, index: 194 });
  });

  it('restores a saved run and drops a damaged one, keeping the bests', () => {
    const rng = seeded(4);
    const run = startRun('classic', rng);
    answer(run, run.question.answer);
    nextQuestion(run, rng);
    const good = { v: 1, best: { classic: 12, reverse: 0 }, run };
    const copy = (): typeof good => JSON.parse(JSON.stringify(good));
    expect(readSave(copy())).toEqual(good);

    const damage: ((s: { run: Run }) => void)[] = [
      (s) => (s.run.score = 50),
      (s) => (s.run.lives = 9),
      (s) => (s.run.index = 5),
      (s) => s.run.deck.pop(),
      (s) => (s.run.deck[9] = s.run.deck[8]),
      (s) => (s.run.question.choices = ['fr']),
      (s) => (s.run.question.choices[0] = 'zz'),
      (s) => (s.run.question.picked = 'zz'),
      (s) => (s.run.mode = 'other' as Run['mode']),
    ];
    for (const change of damage) {
      const bad = copy();
      change(bad);
      expect(readSave(bad), change.toString()).toEqual({ ...good, run: null });
    }
    const empty = { v: 1, best: { classic: 0, reverse: 0 }, run: null };
    for (const raw of [null, 7, 'x', {}, { best: { classic: -4, reverse: 'a' } }]) {
      expect(readSave(raw)).toEqual(empty);
    }
  });
});
