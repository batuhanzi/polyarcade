export const UNLOCK_CODE = '1337';

export type CalculatorOperator = '+' | '-' | '*' | '/';

export interface CalculatorState {
  display: string;
  expression: string;
  accumulator: number | null;
  pendingOperator: CalculatorOperator | null;
  waitingForOperand: boolean;
  lastOperator: CalculatorOperator | null;
  lastOperand: number | null;
  justEvaluated: boolean;
  isStandaloneEntry: boolean;
  isError: boolean;
}

export interface EvaluateResult {
  state: CalculatorState;
  unlocked: boolean;
}

const MAX_INPUT_DIGITS = 12;

export function formatOperatorSymbol(op: CalculatorOperator): string {
  switch (op) {
    case '+':
      return '+';
    case '-':
      return '−';
    case '*':
      return '×';
    case '/':
      return '÷';
  }
}

function countDigits(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch >= '0' && ch <= '9') {
      count++;
    }
  }
  return count;
}

function parseDisplay(display: string): number {
  const num = Number.parseFloat(display);
  if (!Number.isFinite(num)) return Number.NaN;
  return Object.is(num, -0) || num === 0 ? 0 : num;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  const normalized = Object.is(value, -0) || value === 0 ? 0 : value;
  const rounded = Number(normalized.toPrecision(12));
  const clean = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const abs = Math.abs(clean);

  if (abs !== 0 && (abs >= 1e12 || abs < 1e-7)) {
    const [mantissa, exp] = clean.toExponential(6).split('e');
    const trimmed = mantissa.replace(/\.?0+$/, '');
    return `${trimmed}e${exp}`;
  }

  const str = String(clean);
  if (str.includes('e')) {
    return clean.toFixed(12).replace(/\.?0+$/, '');
  }
  return str;
}

function applyOperator(left: number, op: CalculatorOperator, right: number): number {
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? Number.NaN : left / right;
  }
}

function createErrorState(expression = ''): CalculatorState {
  return {
    display: 'Error',
    expression,
    accumulator: null,
    pendingOperator: null,
    waitingForOperand: false,
    lastOperator: null,
    lastOperand: null,
    justEvaluated: false,
    isStandaloneEntry: false,
    isError: true,
  };
}

export function createCalculatorState(): CalculatorState {
  return {
    display: '0',
    expression: '',
    accumulator: null,
    pendingOperator: null,
    waitingForOperand: false,
    lastOperator: null,
    lastOperand: null,
    justEvaluated: false,
    isStandaloneEntry: false,
    isError: false,
  };
}

export function clearAll(): CalculatorState {
  return createCalculatorState();
}

export function getClearLabel(state: CalculatorState): 'C' | 'AC' {
  if (
    !state.isError &&
    !state.waitingForOperand &&
    !state.justEvaluated &&
    state.display !== '0'
  ) {
    return 'C';
  }
  return 'AC';
}

export function clearEntryOrAll(state: CalculatorState): CalculatorState {
  if (getClearLabel(state) === 'AC') {
    return clearAll();
  }
  if (state.pendingOperator !== null) {
    return {
      ...state,
      display: '0',
      waitingForOperand: true,
      isStandaloneEntry: false,
    };
  }
  return clearAll();
}

export function inputDigit(state: CalculatorState, digit: string): CalculatorState {
  if (!/^[0-9]$/.test(digit)) return state;

  if (state.isError) {
    return {
      ...createCalculatorState(),
      display: digit,
      isStandaloneEntry: true,
    };
  }

  if (state.justEvaluated && state.pendingOperator === null) {
    return {
      ...createCalculatorState(),
      display: digit,
      isStandaloneEntry: true,
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: digit,
      waitingForOperand: false,
      isStandaloneEntry: state.pendingOperator === null,
    };
  }

  if (state.display === '0') {
    return {
      ...state,
      display: digit,
      isStandaloneEntry: state.pendingOperator === null,
    };
  }

  if (countDigits(state.display) >= MAX_INPUT_DIGITS) {
    return state;
  }

  return {
    ...state,
    display: state.display + digit,
    isStandaloneEntry: state.pendingOperator === null,
  };
}

export function inputDecimal(state: CalculatorState): CalculatorState {
  if (state.isError) {
    return {
      ...createCalculatorState(),
      display: '0.',
      isStandaloneEntry: true,
    };
  }

  if (state.justEvaluated && state.pendingOperator === null) {
    return {
      ...createCalculatorState(),
      display: '0.',
      isStandaloneEntry: true,
    };
  }

  if (state.waitingForOperand) {
    return {
      ...state,
      display: '0.',
      waitingForOperand: false,
      isStandaloneEntry: state.pendingOperator === null,
    };
  }

  if (state.display.includes('.')) {
    return state;
  }

  return {
    ...state,
    display: state.display + '.',
    isStandaloneEntry: state.pendingOperator === null,
  };
}

export function inputOperator(state: CalculatorState, op: CalculatorOperator): CalculatorState {
  if (state.isError) return state;

  if (state.pendingOperator !== null && state.waitingForOperand && state.accumulator !== null) {
    return {
      ...state,
      pendingOperator: op,
      expression: `${formatNumber(state.accumulator)} ${formatOperatorSymbol(op)}`,
      isStandaloneEntry: false,
    };
  }

  const currentVal = parseDisplay(state.display);

  if (state.pendingOperator !== null && !state.waitingForOperand && state.accumulator !== null) {
    const result = applyOperator(state.accumulator, state.pendingOperator, currentVal);
    if (!Number.isFinite(result)) {
      return createErrorState(
        `${formatNumber(state.accumulator)} ${formatOperatorSymbol(state.pendingOperator)} ${formatNumber(currentVal)} =`
      );
    }
    const formatted = formatNumber(result);
    const nextAcc = parseDisplay(formatted);
    return {
      display: formatted,
      expression: `${formatted} ${formatOperatorSymbol(op)}`,
      accumulator: nextAcc,
      pendingOperator: op,
      waitingForOperand: true,
      lastOperator: null,
      lastOperand: null,
      justEvaluated: false,
      isStandaloneEntry: false,
      isError: false,
    };
  }

  const formatted = formatNumber(currentVal);
  return {
    ...state,
    display: formatted,
    expression: `${formatted} ${formatOperatorSymbol(op)}`,
    accumulator: currentVal,
    pendingOperator: op,
    waitingForOperand: true,
    lastOperator: null,
    lastOperand: null,
    justEvaluated: false,
    isStandaloneEntry: false,
  };
}

export function toggleSign(state: CalculatorState): CalculatorState {
  if (state.isError) return state;

  if (state.display === '0') {
    return state;
  }

  const numeric = Number.parseFloat(state.display);
  if (numeric === 0 && !state.display.includes('.')) {
    return { ...state, display: '0' };
  }

  const nextDisplay = state.display.startsWith('-')
    ? state.display.slice(1)
    : '-' + state.display;

  return {
    ...state,
    display: nextDisplay,
    waitingForOperand: false,
    isStandaloneEntry:
      state.pendingOperator === null && !state.justEvaluated ? state.isStandaloneEntry : false,
  };
}

export function inputPercent(state: CalculatorState): CalculatorState {
  if (state.isError) return state;

  const currentVal = parseDisplay(state.display);

  if (state.pendingOperator !== null && state.accumulator !== null) {
    const isAdditive = state.pendingOperator === '+' || state.pendingOperator === '-';
    const result = isAdditive ? state.accumulator * (currentVal / 100) : currentVal / 100;
    if (!Number.isFinite(result)) {
      return createErrorState();
    }
    const formatted = formatNumber(result);
    return {
      ...state,
      display: formatted,
      expression: `${formatNumber(state.accumulator)} ${formatOperatorSymbol(state.pendingOperator)} ${formatted}`,
      waitingForOperand: false,
      isStandaloneEntry: false,
    };
  }

  const result = currentVal / 100;
  if (!Number.isFinite(result)) {
    return createErrorState();
  }
  const formatted = formatNumber(result);
  return {
    ...state,
    display: formatted,
    expression: '',
    waitingForOperand: false,
    lastOperator: null,
    lastOperand: null,
    justEvaluated: true,
    isStandaloneEntry: false,
  };
}

export function backspace(state: CalculatorState): CalculatorState {
  if (state.isError) {
    return createCalculatorState();
  }
  if (state.waitingForOperand || state.justEvaluated) {
    return state;
  }

  const sliced = state.display.slice(0, -1);
  const nextDisplay = sliced === '' || sliced === '-' || sliced === '-0' ? '0' : sliced;

  return {
    ...state,
    display: nextDisplay,
  };
}

export function evaluate(state: CalculatorState): EvaluateResult {
  if (state.isError) {
    return { state, unlocked: false };
  }

  if (state.isStandaloneEntry && state.display === UNLOCK_CODE) {
    return { state: createCalculatorState(), unlocked: true };
  }

  if (state.pendingOperator !== null && state.accumulator !== null) {
    const right = parseDisplay(state.display);
    const expr = `${formatNumber(state.accumulator)} ${formatOperatorSymbol(state.pendingOperator)} ${formatNumber(right)} =`;
    const result = applyOperator(state.accumulator, state.pendingOperator, right);
    if (!Number.isFinite(result)) {
      return { state: createErrorState(expr), unlocked: false };
    }
    const formatted = formatNumber(result);
    return {
      state: {
        display: formatted,
        expression: expr,
        accumulator: null,
        pendingOperator: null,
        waitingForOperand: false,
        lastOperator: state.pendingOperator,
        lastOperand: right,
        justEvaluated: true,
        isStandaloneEntry: false,
        isError: false,
      },
      unlocked: false,
    };
  }

  if (state.lastOperator !== null && state.lastOperand !== null) {
    const left = parseDisplay(state.display);
    const expr = `${formatNumber(left)} ${formatOperatorSymbol(state.lastOperator)} ${formatNumber(state.lastOperand)} =`;
    const result = applyOperator(left, state.lastOperator, state.lastOperand);
    if (!Number.isFinite(result)) {
      return { state: createErrorState(expr), unlocked: false };
    }
    const formatted = formatNumber(result);
    return {
      state: {
        display: formatted,
        expression: expr,
        accumulator: null,
        pendingOperator: null,
        waitingForOperand: false,
        lastOperator: state.lastOperator,
        lastOperand: state.lastOperand,
        justEvaluated: true,
        isStandaloneEntry: false,
        isError: false,
      },
      unlocked: false,
    };
  }

  const val = parseDisplay(state.display);
  const formatted = formatNumber(val);
  return {
    state: {
      ...state,
      display: formatted,
      expression: `${formatted} =`,
      waitingForOperand: false,
      justEvaluated: true,
      isStandaloneEntry: false,
    },
    unlocked: false,
  };
}
