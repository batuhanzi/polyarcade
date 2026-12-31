import { describe, expect, it } from 'vitest';
import {
  UNLOCK_CODE,
  backspace,
  clearAll,
  clearEntryOrAll,
  createCalculatorState,
  evaluate,
  getClearLabel,
  inputDecimal,
  inputDigit,
  inputOperator,
  inputPercent,
  toggleSign,
  type CalculatorOperator,
  type CalculatorState,
} from '../calculator-engine';

function typeDigits(state: CalculatorState, digits: string): CalculatorState {
  let s = state;
  for (const ch of digits) {
    s = ch === '.' ? inputDecimal(s) : inputDigit(s, ch);
  }
  return s;
}

function calcSequence(
  tokens: Array<string | CalculatorOperator>
): { state: CalculatorState; unlocked: boolean } {
  let state = createCalculatorState();
  let unlocked = false;
  for (const token of tokens) {
    if (token === '=') {
      const res = evaluate(state);
      state = res.state;
      unlocked = res.unlocked;
    } else if (token === '+' || token === '-' || token === '*' || token === '/') {
      state = inputOperator(state, token);
    } else if (token === '%') {
      state = inputPercent(state);
    } else if (token === '±') {
      state = toggleSign(state);
    } else if (token === 'BS') {
      state = backspace(state);
    } else if (token === 'C') {
      state = clearEntryOrAll(state);
    } else if (token === 'AC') {
      state = clearAll();
    } else {
      state = typeDigits(state, token);
    }
  }
  return { state, unlocked };
}

describe('calculator-engine arithmetic', () => {
  it('performs basic +, -, *, / and avoids 0.1 + 0.2 floating-point noise', () => {
    expect(calcSequence(['12', '+', '30', '=']).state.display).toBe('42');
    expect(calcSequence(['100', '-', '37', '=']).state.display).toBe('63');
    expect(calcSequence(['12', '*', '9', '=']).state.display).toBe('108');
    expect(calcSequence(['84', '/', '7', '=']).state.display).toBe('12');
    expect(calcSequence(['0.1', '+', '0.2', '=']).state.display).toBe('0.3');
  });

  it('supports repeated equals (5 + 3 = 8, = 11, = 14)', () => {
    let state = createCalculatorState();
    state = typeDigits(state, '5');
    state = inputOperator(state, '+');
    state = typeDigits(state, '3');

    let res = evaluate(state);
    expect(res.unlocked).toBe(false);
    expect(res.state.display).toBe('8');

    res = evaluate(res.state);
    expect(res.unlocked).toBe(false);
    expect(res.state.display).toBe('11');

    res = evaluate(res.state);
    expect(res.unlocked).toBe(false);
    expect(res.state.display).toBe('14');
  });

  it('supports operator replacement (5 + * 3 = 15)', () => {
    const res = calcSequence(['5', '+', '*', '3', '=']);
    expect(res.unlocked).toBe(false);
    expect(res.state.display).toBe('15');
  });

  it('handles leading zeros, decimal after =, and decimal after operator', () => {
    const leading = typeDigits(createCalculatorState(), '007');
    expect(leading.display).toBe('7');

    // 5 + 2 = 7, then '.' -> '0.'
    let state = calcSequence(['5', '+', '2', '=']).state;
    state = inputDecimal(state);
    expect(state.display).toBe('0.');
    state = inputDigit(state, '5');
    expect(state.display).toBe('0.5');

    // 5 + . -> '0.'
    state = createCalculatorState();
    state = inputDigit(state, '5');
    state = inputOperator(state, '+');
    state = inputDecimal(state);
    expect(state.display).toBe('0.');
    state = inputDigit(state, '2');
    expect(evaluate(state).state.display).toBe('5.2');
  });

  it('enforces -0 hygiene on toggleSign and arithmetic results', () => {
    let state = createCalculatorState();
    state = toggleSign(state);
    expect(state.display).toBe('0');

    // -5 * 0 = 0 (not -0)
    const zeroProd = calcSequence(['5', '±', '*', '0', '=']);
    expect(zeroProd.state.display).toBe('0');
  });

  it('implements standalone, additive, and multiplicative % semantics', () => {
    // Standalone: 50 % -> 0.5
    const standalone = calcSequence(['50', '%']);
    expect(standalone.state.display).toBe('0.5');

    // Additive: 200 + 10 % -> 20, = -> 220
    let state = typeDigits(createCalculatorState(), '200');
    state = inputOperator(state, '+');
    state = typeDigits(state, '10');
    state = inputPercent(state);
    expect(state.display).toBe('20');
    expect(evaluate(state).state.display).toBe('220');

    // Subtractive: 200 - 10 % -> 20, = -> 180
    expect(calcSequence(['200', '-', '10', '%', '=']).state.display).toBe('180');

    // Multiplicative: 200 * 10 % -> 0.1, = -> 20
    state = typeDigits(createCalculatorState(), '200');
    state = inputOperator(state, '*');
    state = typeDigits(state, '10');
    state = inputPercent(state);
    expect(state.display).toBe('0.1');
    expect(evaluate(state).state.display).toBe('20');
  });

  it('caps manual digit entry at 12 digits and formats large/tiny numbers in scientific notation', () => {
    const capped = typeDigits(createCalculatorState(), '123456789012345');
    expect(capped.display).toBe('123456789012');

    // >= 1e12 uses scientific notation
    const large = calcSequence(['1000000', '*', '1000000', '=']);
    expect(large.state.display).toBe('1e+12');

    // 0 < |x| < 1e-7 uses scientific notation
    const tiny = calcSequence(['1', '/', '100000000', '=']);
    expect(tiny.state.display).toBe('1e-8');
  });

  it('handles divide-by-zero Error and recovers cleanly without slicing Error into Erro', () => {
    const errRes = calcSequence(['9', '/', '0', '=']);
    expect(errRes.unlocked).toBe(false);
    expect(errRes.state.display).toBe('Error');
    expect(errRes.state.isError).toBe(true);

    // Backspace on Error resets cleanly instead of slicing to 'Erro'
    const afterBs = backspace(errRes.state);
    expect(afterBs.display).toBe('0');
    expect(afterBs.isError).toBe(false);

    // Typing a digit on Error starts fresh
    const afterDigit = inputDigit(errRes.state, '4');
    expect(afterDigit.display).toBe('4');
    expect(afterDigit.isError).toBe(false);

    // Typing decimal on Error starts fresh at '0.'
    const afterDec = inputDecimal(errRes.state);
    expect(afterDec.display).toBe('0.');
    expect(afterDec.isError).toBe(false);
  });

  it('toggles dynamic C / AC clear button correctly', () => {
    let state = createCalculatorState();
    expect(getClearLabel(state)).toBe('AC');

    state = typeDigits(state, '5');
    expect(getClearLabel(state)).toBe('C');

    state = inputOperator(state, '+');
    expect(getClearLabel(state)).toBe('AC');

    state = typeDigits(state, '9');
    expect(getClearLabel(state)).toBe('C');

    // Pressing C clears only the current entry '9', preserving '5 +'
    state = clearEntryOrAll(state);
    expect(state.display).toBe('0');
    expect(state.pendingOperator).toBe('+');
    expect(state.accumulator).toBe(5);
    expect(getClearLabel(state)).toBe('AC');

    // Pressing AC now clears the full expression
    state = clearEntryOrAll(state);
    expect(state.display).toBe('0');
    expect(state.pendingOperator).toBeNull();
    expect(state.accumulator).toBeNull();
  });
});

describe('calculator-engine unlock rules', () => {
  it('unlocks on standalone 33 = and resets display to 0', () => {
    const res = calcSequence([UNLOCK_CODE, '=']);
    expect(res.unlocked).toBe(true);
    expect(res.state.display).toBe('0');
    expect(res.state.expression).toBe('');
  });

  it('unlocks on 033 = (leading zero normalized to 33)', () => {
    const res = calcSequence(['033', '=']);
    expect(res.unlocked).toBe(true);
    expect(res.state.display).toBe('0');
  });

  it('unlocks on 338 + Backspace + =', () => {
    const res = calcSequence(['338', 'BS', '=']);
    expect(res.unlocked).toBe(true);
    expect(res.state.display).toBe('0');
  });

  it('unlocks when typing 33 = immediately after a prior calculation (5 + 2 = 7, then 33 =)', () => {
    const first = calcSequence(['5', '+', '2', '=']);
    expect(first.unlocked).toBe(false);
    expect(first.state.display).toBe('7');

    const typed = typeDigits(first.state, '33');
    expect(typed.display).toBe('33');
    expect(typed.isStandaloneEntry).toBe(true);

    const second = evaluate(typed);
    expect(second.unlocked).toBe(true);
    expect(second.state.display).toBe('0');
  });

  it('does NOT unlock on 30 + 3 = even when pressing = a second time', () => {
    const first = calcSequence(['30', '+', '3', '=']);
    expect(first.unlocked).toBe(false);
    expect(first.state.display).toBe('33');
    expect(first.state.isStandaloneEntry).toBe(false);

    const second = evaluate(first.state);
    expect(second.unlocked).toBe(false);
    expect(second.state.display).toBe('36');

    // Also verify 33 + 0 = then = stays locked even though display remains '33'
    const zeroAdd1 = calcSequence(['33', '+', '0', '=']);
    expect(zeroAdd1.unlocked).toBe(false);
    expect(zeroAdd1.state.display).toBe('33');
    const zeroAdd2 = evaluate(zeroAdd1.state);
    expect(zeroAdd2.unlocked).toBe(false);
    expect(zeroAdd2.state.display).toBe('33');
  });

  it('does NOT unlock on 33.0 = (formats to 33 without unlocking, even on second =)', () => {
    const first = calcSequence(['33.0', '=']);
    expect(first.unlocked).toBe(false);
    expect(first.state.display).toBe('33');

    const second = evaluate(first.state);
    expect(second.unlocked).toBe(false);
    expect(second.state.display).toBe('33');
  });

  it('does NOT unlock on numbers that only contain the code, or when it is part of a sum', () => {
    for (const keys of [['3', '='], ['333', '='], ['1337', '='], ['33', '±', '='], ['5', '+', '33', '='], ['33', '-', '5', '=']]) {
      expect(calcSequence(keys).unlocked, keys.join(' ')).toBe(false);
    }
  });

  it('does NOT unlock on 3300 % =', () => {
    const res = calcSequence(['3300', '%', '=']);
    expect(res.unlocked).toBe(false);
    expect(res.state.display).toBe('33');
  });
});
