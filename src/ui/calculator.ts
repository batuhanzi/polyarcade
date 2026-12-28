import { themeManager } from '../core/theme';
import {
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
} from './calculator-engine';

export interface CalculatorOptions {
  isLocked: () => boolean;
  onUnlock: () => void;
}

export interface CalculatorHandle {
  reset: () => void;
  destroy: () => void;
}

const MOON_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>
</svg>`;

const SUN_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="4"/>
  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
</svg>`;

const CALC_KEYS = new Set([
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '.',
  '+',
  '-',
  '*',
  '/',
  '%',
  'Enter',
  '=',
  ' ',
  'Backspace',
  'Escape',
]);

interface KeySpec {
  label: string;
  ariaLabel: string;
  className: string;
  action: 'clear' | 'sign' | 'percent' | 'operator' | 'digit' | 'decimal' | 'equals';
  value?: string;
}

const KEYPAD: readonly KeySpec[] = [
  { label: 'AC', ariaLabel: 'All Clear', className: 'calc-key calc-key-fn', action: 'clear' },
  { label: '±', ariaLabel: 'Toggle Sign', className: 'calc-key calc-key-fn', action: 'sign' },
  { label: '%', ariaLabel: 'Percent', className: 'calc-key calc-key-fn', action: 'percent' },
  { label: '÷', ariaLabel: 'Divide', className: 'calc-key calc-key-op', action: 'operator', value: '/' },
  { label: '7', ariaLabel: '7', className: 'calc-key', action: 'digit', value: '7' },
  { label: '8', ariaLabel: '8', className: 'calc-key', action: 'digit', value: '8' },
  { label: '9', ariaLabel: '9', className: 'calc-key', action: 'digit', value: '9' },
  { label: '×', ariaLabel: 'Multiply', className: 'calc-key calc-key-op', action: 'operator', value: '*' },
  { label: '4', ariaLabel: '4', className: 'calc-key', action: 'digit', value: '4' },
  { label: '5', ariaLabel: '5', className: 'calc-key', action: 'digit', value: '5' },
  { label: '6', ariaLabel: '6', className: 'calc-key', action: 'digit', value: '6' },
  { label: '−', ariaLabel: 'Subtract', className: 'calc-key calc-key-op', action: 'operator', value: '-' },
  { label: '1', ariaLabel: '1', className: 'calc-key', action: 'digit', value: '1' },
  { label: '2', ariaLabel: '2', className: 'calc-key', action: 'digit', value: '2' },
  { label: '3', ariaLabel: '3', className: 'calc-key', action: 'digit', value: '3' },
  { label: '+', ariaLabel: 'Add', className: 'calc-key calc-key-op', action: 'operator', value: '+' },
  { label: '0', ariaLabel: '0', className: 'calc-key calc-key-zero', action: 'digit', value: '0' },
  { label: '.', ariaLabel: 'Decimal Point', className: 'calc-key', action: 'decimal' },
  { label: '=', ariaLabel: 'Equals', className: 'calc-key calc-key-eq', action: 'equals' },
];

export function mountCalculator(
  container: HTMLElement,
  opts: CalculatorOptions
): CalculatorHandle {
  let state: CalculatorState = createCalculatorState();

  const card = document.createElement('div');
  card.className = 'calc-card';
  card.setAttribute('role', 'application');
  card.setAttribute('aria-label', 'Calculator');

  const topbar = document.createElement('div');
  topbar.className = 'calc-topbar';

  const title = document.createElement('span');
  title.className = 'calc-title';
  title.textContent = 'Calculator';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'calc-theme-btn';

  const updateThemeBtn = (): void => {
    const isDark = themeManager.getMode() === 'dark';
    themeBtn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
    const label = isDark ? 'Switch to light theme' : 'Switch to dark theme';
    themeBtn.setAttribute('aria-label', label);
    themeBtn.title = label;
  };
  updateThemeBtn();

  themeBtn.addEventListener('click', () => {
    themeBtn.blur();
    themeManager.toggle();
  });

  const unsubTheme = themeManager.onChange(() => {
    updateThemeBtn();
  });

  topbar.append(title, themeBtn);

  const displayWrap = document.createElement('div');
  displayWrap.className = 'calc-display';

  const exprEl = document.createElement('div');
  exprEl.className = 'calc-expr';
  exprEl.setAttribute('aria-live', 'off');

  const readoutEl = document.createElement('div');
  readoutEl.className = 'calc-readout';
  readoutEl.setAttribute('aria-live', 'polite');

  displayWrap.append(exprEl, readoutEl);

  const grid = document.createElement('div');
  grid.className = 'calc-grid';

  let clearBtn: HTMLButtonElement | null = null;
  const opButtons = new Map<CalculatorOperator, HTMLButtonElement>();

  const render = (): void => {
    exprEl.textContent = state.expression;
    readoutEl.textContent = state.display;

    if (clearBtn) {
      const label = getClearLabel(state);
      clearBtn.textContent = label;
      clearBtn.setAttribute('aria-label', label === 'C' ? 'Clear Entry' : 'All Clear');
    }

    for (const [op, btn] of opButtons.entries()) {
      const active = state.pendingOperator === op && state.waitingForOperand;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };

  const handleEvaluate = (): void => {
    const result = evaluate(state);
    state = result.state;
    render();
    if (result.unlocked) {
      opts.onUnlock();
    }
  };

  for (const spec of KEYPAD) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = spec.className;
    btn.textContent = spec.label;
    btn.setAttribute('aria-label', spec.ariaLabel);

    if (spec.action === 'clear') {
      clearBtn = btn;
    } else if (spec.action === 'operator' && spec.value) {
      opButtons.set(spec.value as CalculatorOperator, btn);
    }

    btn.addEventListener('click', () => {
      btn.blur();
      switch (spec.action) {
        case 'clear':
          state = clearEntryOrAll(state);
          render();
          break;
        case 'sign':
          state = toggleSign(state);
          render();
          break;
        case 'percent':
          state = inputPercent(state);
          render();
          break;
        case 'operator':
          if (spec.value) {
            state = inputOperator(state, spec.value as CalculatorOperator);
            render();
          }
          break;
        case 'digit':
          if (spec.value) {
            state = inputDigit(state, spec.value);
            render();
          }
          break;
        case 'decimal':
          state = inputDecimal(state);
          render();
          break;
        case 'equals':
          handleEvaluate();
          break;
      }
    });

    grid.appendChild(btn);
  }

  card.append(topbar, displayWrap, grid);
  container.innerHTML = '';
  container.appendChild(card);
  render();

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!opts.isLocked()) return;

    e.stopImmediatePropagation();

    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    const key = e.key;
    if (!CALC_KEYS.has(key)) {
      return;
    }

    e.preventDefault();

    if (key >= '0' && key <= '9') {
      state = inputDigit(state, key);
      render();
      return;
    }

    switch (key) {
      case '.':
        state = inputDecimal(state);
        render();
        break;
      case '+':
      case '-':
      case '*':
      case '/':
        state = inputOperator(state, key);
        render();
        break;
      case '%':
        state = inputPercent(state);
        render();
        break;
      case 'Enter':
      case '=':
        handleEvaluate();
        break;
      case 'Backspace':
        state = backspace(state);
        render();
        break;
      case 'Escape':
        state = clearAll();
        render();
        break;
      case ' ':
        break;
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (!opts.isLocked()) return;

    e.stopImmediatePropagation();

    if (!e.ctrlKey && !e.metaKey && !e.altKey && CALC_KEYS.has(e.key)) {
      e.preventDefault();
    }
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);

  return {
    reset: () => {
      state = createCalculatorState();
      render();
    },
    destroy: () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      unsubTheme();
      container.innerHTML = '';
    },
  };
}
