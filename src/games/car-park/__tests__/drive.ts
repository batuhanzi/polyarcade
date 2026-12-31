import type { Input } from '../physics';
import { createTry, stepTry, type Level, type TryState } from '../sim';

/** Saved drives hold each choice of keys for this many steps */
export const HOLD = 12;

const PEDALS = ['none', 'gas', 'reverse', 'handbrake'] as const;

/** One letter a–l per choice: three ways to steer for each pedal */
export const INPUTS: readonly Input[] = PEDALS.flatMap((pedal) =>
  [0, -1, 1].map((turn) => ({
    gas: pedal === 'gas',
    reverse: pedal === 'reverse',
    handbrake: pedal === 'handbrake',
    left: turn < 0,
    right: turn > 0,
  }))
);

export const inputLetter = (i: number): string => String.fromCharCode(97 + i);

/** Plays a saved drive, then holds the handbrake for up to two seconds */
export function replay(level: Level, drive: string, onStep: (st: TryState) => void = () => {}): TryState {
  const st = createTry(level);
  const press = (input: Input, steps: number): void => {
    for (let i = 0; i < steps && !st.result; i++) {
      stepTry(level, st, input);
      onStep(st);
    }
  };
  for (const letter of drive) press(INPUTS[letter.charCodeAt(0) - 97], HOLD);
  press(INPUTS[9], 120);
  return st;
}
