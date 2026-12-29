import { CONFUSED, COUNTRIES, TWINS, type Country } from './countries';

/** classic: see a flag, pick the name. reverse: see a name, pick the flag. */
export type Mode = 'classic' | 'reverse';
export const MODES: readonly Mode[] = ['classic', 'reverse'];
export const LIVES = 3;
export const CHOICES = 4;

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
export const countryOf = (code: string): Country => BY_CODE.get(code)!;

const areTwins = (a: string, b: string): boolean =>
  TWINS.some((pair) => pair.includes(a) && pair.includes(b));

/** Flags people really mix up with this one, then the ones measured as similar */
export const alikeOf = (code: string): readonly string[] => {
  const known = CONFUSED.filter((group) => group.includes(code)).flat();
  return [...new Set([...known, ...countryOf(code).similar])].filter((c) => c !== code);
};

const confusedCount = (code: string): number =>
  new Set(CONFUSED.filter((group) => group.includes(code)).flat()).size - 1;

export interface Question {
  /** Country code of the right answer, also one of the choices */
  answer: string;
  choices: string[];
  /** Code the player picked, or null while the question is open */
  picked: string | null;
}

export interface Run {
  mode: Mode;
  /** Every country once, in the order asked; the current question is deck[index] */
  deck: string[];
  index: number;
  score: number;
  lives: number;
  question: Question;
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Every country once, easy ones first. The wanted tier climbs quickly, because three lives rarely
 * last long: about 3 by question 20 and 5 by question 40. After that all the hard tiers mix.
 */
export function makeDeck(rng: () => number): string[] {
  const left = shuffle(COUNTRIES, rng);
  const deck: string[] = [];
  while (left.length > 0) {
    const i = deck.length;
    const wanted = i < 40 ? 1 + i / 10 + (rng() - 0.5) * 1.6 : 2.5 + rng() * 2.5;
    let pick = 0;
    for (let k = 1; k < left.length; k++) {
      if (Math.abs(left[k].tier - wanted) < Math.abs(left[pick].tier - wanted)) pick = k;
    }
    deck.push(left.splice(pick, 1)[0].code);
  }
  return deck;
}

/** How many of the wrong choices are picked for looking like the answer */
export function lookalikes(index: number): number {
  return index < 5 ? 0 : index < 15 ? 1 : index < 30 ? 2 : 3;
}

export function makeQuestion(answer: string, index: number, rng: () => number): Question {
  const { tier } = countryOf(answer);
  const alike = alikeOf(answer);
  const confused = confusedCount(answer);
  const choices = [answer];
  const add = (codes: readonly string[], limit: number): void => {
    for (const code of codes) {
      if (choices.length >= limit) return;
      if (!choices.some((c) => c === code || areTwins(c, code))) choices.push(code);
    }
  };

  const wanted = lookalikes(index);
  if (confused > 0) add(shuffle(alike.slice(0, confused), rng), 1 + wanted);
  add(shuffle(alike.slice(0, 6), rng), 1 + wanted);
  // The rest are about as well known as the answer, so it does not stand out as the odd one
  const others = shuffle(COUNTRIES, rng).filter(
    (c) => Math.abs(c.tier - tier) <= 1 && (wanted > 0 || !alike.includes(c.code))
  );
  add(others.map((c) => c.code), CHOICES);
  return { answer, choices: shuffle(choices, rng), picked: null };
}

export function startRun(mode: Mode, rng: () => number = Math.random): Run {
  const deck = makeDeck(rng);
  return { mode, deck, index: 0, score: 0, lives: LIVES, question: makeQuestion(deck[0], 0, rng) };
}

/** Records an answer. Returns whether it was right, or null if it does not count. */
export function answer(run: Run, code: string): boolean | null {
  const q = run.question;
  if (q.picked !== null || !q.choices.includes(code)) return null;
  q.picked = code;
  const isRight = code === q.answer;
  if (isRight) run.score++;
  else run.lives--;
  return isRight;
}

/** True once the last answer ended the run: no lives left, or every flag asked */
export const isOver = (run: Run): boolean =>
  run.question.picked !== null && (run.lives === 0 || run.index === run.deck.length - 1);

/** Moves on from an answered question. */
export function nextQuestion(run: Run, rng: () => number = Math.random): void {
  if (run.question.picked === null || isOver(run)) return;
  run.index++;
  run.question = makeQuestion(run.deck[run.index], run.index, rng);
}

export interface SavedFlags {
  v: 1;
  best: Record<Mode, number>;
  run: Run | null;
}

const isCount = (n: unknown, max: number): n is number =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

function readRun(raw: unknown): Run | null {
  if (!raw || typeof raw !== 'object') return null;
  const { mode, deck, index, score, lives, question } = raw as Partial<Run>;
  if (!MODES.includes(mode as Mode) || !Array.isArray(deck) || !question) return null;
  if (deck.length !== COUNTRIES.length || new Set(deck).size !== deck.length) return null;
  if (!deck.every((c) => BY_CODE.has(c))) return null;
  if (!isCount(index, deck.length - 1) || !isCount(score, deck.length) || !isCount(lives, LIVES)) return null;
  const { answer: right, choices, picked } = question;
  if (right !== deck[index] || !Array.isArray(choices) || !choices.includes(right)) return null;
  if (choices.length !== CHOICES || new Set(choices).size !== CHOICES) return null;
  if (!choices.every((c) => BY_CODE.has(c)) || (picked !== null && !choices.includes(picked))) return null;
  // Every answer so far was either a point or a lost life
  if (score + (LIVES - lives) !== index + (picked === null ? 0 : 1)) return null;
  if (lives === 0 && picked === null) return null;
  return { mode: mode as Mode, deck, index, score, lives, question: { answer: right, choices, picked } };
}

/** Reads saved data, keeping whatever part of it is valid. */
export function readSave(raw: unknown): SavedFlags {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SavedFlags>;
  const best = (mode: Mode): number => {
    const n = s.best?.[mode];
    return isCount(n, COUNTRIES.length) ? n : 0;
  };
  return {
    v: 1,
    best: { classic: best('classic'), reverse: best('reverse') },
    run: s.v === 1 ? readRun(s.run) : null,
  };
}
