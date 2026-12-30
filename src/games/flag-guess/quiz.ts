import { CONFUSED, COUNTRIES, TWINS, type Country } from './countries';

/** classic: see a flag, pick the name. reverse: see a name, pick the flag. */
export type Mode = 'classic' | 'reverse';
export const MODES: readonly Mode[] = ['classic', 'reverse'];
export const LIVES = 3;
export const CHOICES = 4;
/** The most flags in one practice session */
export const PRACTICE_SIZE = 12;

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

/** What a run and a practice session share */
export interface Round {
  /** How the current question is asked; in practice this changes from flag to flag */
  mode: Mode;
  /** The countries in the order asked; the current question is deck[index] */
  deck: string[];
  index: number;
  question: Question;
}

export interface Mistake {
  code: string;
  picked: string;
}

/** Its deck holds every country once */
export interface Run extends Round {
  score: number;
  lives: number;
  mistakes: Mistake[];
}

/** A flag on the practice list */
export interface Missed {
  code: string;
  /** The mode of the last mistake */
  mode: Mode;
  /** Right answers in practice since then. The second one takes the flag off the list. */
  right: 0 | 1;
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
  const question = makeQuestion(deck[0], 0, rng);
  return { mode, deck, index: 0, score: 0, lives: LIVES, mistakes: [], question };
}

function pickChoice(q: Question, code: string): boolean | null {
  if (q.picked !== null || !q.choices.includes(code)) return null;
  q.picked = code;
  return code === q.answer;
}

/** Records an answer. Returns whether it was right, or null if it does not count. */
export function answer(run: Run, code: string): boolean | null {
  const isRight = pickChoice(run.question, code);
  if (isRight) run.score++;
  else if (isRight === false) {
    run.lives--;
    run.mistakes.push({ code: run.question.answer, picked: code });
  }
  return isRight;
}

/** True once the last answer ended the round: no lives left, or every flag asked */
export const isOver = (round: Round | Run): boolean =>
  round.question.picked !== null &&
  (('lives' in round && round.lives === 0) || round.index === round.deck.length - 1);

/** Moves on from an answered question. */
export function nextQuestion(run: Run, rng: () => number = Math.random): void {
  if (run.question.picked === null || isOver(run)) return;
  run.index++;
  run.question = makeQuestion(run.deck[run.index], run.index, rng);
}

// ---- Practice ----

/** Puts a flag missed in a run at the front of the list, so the next session has it. */
export function addMissed(missed: Missed[], code: string, mode: Mode): void {
  const at = missed.findIndex((m) => m.code === code);
  if (at >= 0) missed.splice(at, 1);
  missed.unshift({ code, mode, right: 0 });
}

/** Asked the way it was missed; after a right answer, the other way round */
function askMissed(missed: readonly Missed[], code: string, rng: () => number): Pick<Round, 'mode' | 'question'> {
  const { mode, right } = missed.find((m) => m.code === code)!;
  const other = mode === 'classic' ? 'reverse' : 'classic';
  return { mode: right ? other : mode, question: makeQuestion(code, 15, rng) };
}

/** A session with the flags at the front of the list, which must not be empty */
export function startPractice(missed: readonly Missed[], rng: () => number = Math.random): Round {
  const deck = shuffle(missed.slice(0, PRACTICE_SIZE), rng).map((m) => m.code);
  return { deck, index: 0, ...askMissed(missed, deck[0], rng) };
}

/** Like answer, but updates the list. A flag that stays on it moves to the back. */
export function answerPractice(round: Round, missed: Missed[], code: string): boolean | null {
  const isRight = pickChoice(round.question, code);
  if (isRight === null) return null;
  const at = missed.findIndex((m) => m.code === round.question.answer);
  const [flag] = missed.splice(at, 1);
  if (!isRight) missed.push({ code: flag.code, mode: round.mode, right: 0 });
  else if (flag.right === 0) missed.push({ ...flag, right: 1 });
  return isRight;
}

export function nextPractice(round: Round, missed: readonly Missed[], rng: () => number = Math.random): void {
  if (round.question.picked === null || isOver(round)) return;
  round.index++;
  Object.assign(round, askMissed(missed, round.deck[round.index], rng));
}

/** The flags answered so far: off the list, right for the first time, or wrong */
export function practiceResult(round: Round, missed: readonly Missed[]): Record<'learnt' | 'once' | 'wrong', string[]> {
  const result = { learnt: [] as string[], once: [] as string[], wrong: [] as string[] };
  for (const code of round.deck.slice(0, round.index + (round.question.picked === null ? 0 : 1))) {
    const flag = missed.find((m) => m.code === code);
    result[!flag ? 'learnt' : flag.right ? 'once' : 'wrong'].push(code);
  }
  return result;
}

// ---- Saved data ----

export interface SavedFlags {
  v: 1;
  best: Record<Mode, number>;
  /** At most one of run and practice is under way */
  run: Run | null;
  practice: Round | null;
  missed: Missed[];
}

const isCount = (n: unknown, max: number): n is number =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

const isCode = (code: unknown): code is string => BY_CODE.has(code as string);

function readRound(raw: unknown): Round | null {
  if (!raw || typeof raw !== 'object') return null;
  const { mode, deck, index, question } = raw as Partial<Round>;
  if (!MODES.includes(mode as Mode) || !Array.isArray(deck) || !question) return null;
  if (new Set(deck).size !== deck.length || !deck.every(isCode)) return null;
  if (!isCount(index, deck.length - 1)) return null;
  const { answer: right, choices, picked } = question;
  if (right !== deck[index] || !Array.isArray(choices) || !choices.includes(right)) return null;
  if (choices.length !== CHOICES || new Set(choices).size !== CHOICES) return null;
  if (!choices.every(isCode) || (picked !== null && !choices.includes(picked))) return null;
  return { mode: mode as Mode, deck, index, question: { answer: right, choices, picked } };
}

function readRun(raw: unknown): Run | null {
  const round = readRound(raw);
  if (!round || round.deck.length !== COUNTRIES.length) return null;
  const { score, lives, mistakes } = raw as Partial<Run>;
  if (!isCount(score, COUNTRIES.length) || !isCount(lives, LIVES)) return null;
  // Every answer so far was either a point or a lost life
  const answered = round.index + (round.question.picked === null ? 0 : 1);
  if (score + (LIVES - lives) !== answered) return null;
  if (lives === 0 && round.question.picked === null) return null;
  // Runs saved before mistakes were kept go on without the early ones
  const asked = round.deck.slice(0, answered);
  const isValid =
    Array.isArray(mistakes) &&
    mistakes.length <= LIVES - lives &&
    new Set(mistakes.map((m) => m?.code)).size === mistakes.length &&
    mistakes.every((m) => asked.includes(m?.code) && isCode(m.picked) && m.picked !== m.code);
  return {
    ...round,
    score,
    lives,
    mistakes: isValid ? mistakes.map(({ code, picked }) => ({ code, picked })) : [],
  };
}

function readMissed(raw: unknown): Missed[] {
  const out: Missed[] = [];
  for (const m of Array.isArray(raw) ? (raw as (Partial<Missed> | null)[]) : []) {
    if (!m || !isCode(m.code) || !MODES.includes(m.mode as Mode) || !isCount(m.right, 1)) continue;
    if (!out.some((o) => o.code === m.code)) out.push({ code: m.code, mode: m.mode!, right: m.right });
  }
  return out;
}

function readPractice(raw: unknown, missed: readonly Missed[]): Round | null {
  const round = readRound(raw);
  if (!round || round.deck.length > PRACTICE_SIZE) return null;
  const { index, question, deck } = round;
  // Whatever is still to be asked, or was just missed, must be on the list
  const waiting = deck.slice(question.picked === question.answer ? index + 1 : index);
  return waiting.every((code) => missed.some((m) => m.code === code)) ? round : null;
}

/** Reads saved data, keeping whatever part of it is valid. */
export function readSave(raw: unknown): SavedFlags {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SavedFlags>;
  const best = (mode: Mode): number => {
    const n = s.best?.[mode];
    return isCount(n, COUNTRIES.length) ? n : 0;
  };
  const run = s.v === 1 ? readRun(s.run) : null;
  const missed = readMissed(s.missed);
  return {
    v: 1,
    best: { classic: best('classic'), reverse: best('reverse') },
    run,
    practice: s.v === 1 && !run ? readPractice(s.practice, missed) : null,
    missed,
  };
}
