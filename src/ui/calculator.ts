import { themeManager } from '../core/theme';
import {
  UNIT_CATEGORIES,
  UNITS_BY_CATEGORY,
  computeDiscount,
  computeMargin,
  convertUnit,
  formatToolNumber,
  percentChange,
  percentOf,
  whatPercentOf,
  type UnitCategory,
} from './calc-tools';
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

type ToolTabId = 'standard' | 'converter' | 'percentage' | 'margin';

interface ToolMeta {
  id: ToolTabId;
  navLabel: string;
  title: string;
  lead: string;
}

const TOOL_TABS: readonly ToolMeta[] = [
  {
    id: 'standard',
    navLabel: 'Standard',
    title: 'Standard Calculator',
    lead: 'Everyday arithmetic with live calculation tape, keyboard input, and instant precision.',
  },
  {
    id: 'converter',
    navLabel: 'Unit Converter',
    title: 'Unit Converter',
    lead: 'Fast metric, imperial, temperature, and digital storage conversions with exact factors.',
  },
  {
    id: 'percentage',
    navLabel: 'Percentage',
    title: 'Percentage Calculator',
    lead: 'Calculate percentages of totals, ratios, and percent increase or decrease.',
  },
  {
    id: 'margin',
    navLabel: 'Discount & Margin',
    title: 'Discount & Margin Calculator',
    lead: 'Compute sale prices, savings, gross profit margin, and markup in seconds.',
  },
];

const LOGO_SVG = `<svg class="cd-logo" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <rect x="2" y="2" width="24" height="24" rx="6" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/>
  <rect x="6.5" y="6.5" width="15" height="4.5" rx="1.5" fill="currentColor" fill-opacity="0.25"/>
  <circle cx="8.5" cy="15.5" r="1.4" fill="currentColor"/>
  <circle cx="14" cy="15.5" r="1.4" fill="currentColor"/>
  <circle cx="19.5" cy="15.5" r="1.4" fill="currentColor"/>
  <circle cx="8.5" cy="20.5" r="1.4" fill="currentColor"/>
  <circle cx="14" cy="20.5" r="1.4" fill="currentColor"/>
  <rect x="18" y="19.1" width="3" height="2.8" rx="1" fill="currentColor"/>
</svg>`;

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

interface HistoryEntry {
  expr: string;
  result: string;
}

const MAX_HISTORY = 25;

function isFormControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'TEXTAREA' ||
    target.isContentEditable
  );
}

function parseInputNumber(raw: string): number {
  if (raw.trim() === '') return Number.NaN;
  return Number(raw);
}

export function mountCalculator(
  container: HTMLElement,
  opts: CalculatorOptions
): CalculatorHandle {
  let state: CalculatorState = createCalculatorState();
  let activeTab: ToolTabId = 'standard';
  let history: HistoryEntry[] = [];

  // Root page shell
  const page = document.createElement('div');
  page.className = 'cd-page';

  // --- Sticky Header ---
  const header = document.createElement('header');
  header.className = 'cd-header';

  const headerInner = document.createElement('div');
  headerInner.className = 'cd-header-inner';

  const brandBtn = document.createElement('button');
  brandBtn.type = 'button';
  brandBtn.className = 'cd-brand';
  brandBtn.setAttribute('aria-label', 'CalcDesk Home');
  brandBtn.innerHTML = `${LOGO_SVG}<span class="cd-brand-name">CalcDesk</span><span class="cd-brand-tag">Unit &amp; Math Tools</span>`;

  const nav = document.createElement('nav');
  nav.className = 'cd-nav';
  nav.setAttribute('aria-label', 'Calculator tools');

  const navButtons = new Map<ToolTabId, HTMLButtonElement>();
  for (const meta of TOOL_TABS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cd-nav-btn';
    btn.textContent = meta.navLabel;
    btn.addEventListener('click', () => {
      btn.blur();
      setActiveTab(meta.id);
    });
    navButtons.set(meta.id, btn);
    nav.appendChild(btn);
  }

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'cd-theme-btn';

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

  brandBtn.addEventListener('click', () => {
    brandBtn.blur();
    setActiveTab('standard');
    container.scrollTop = 0;
  });

  headerInner.append(brandBtn, nav, themeBtn);
  header.appendChild(headerInner);

  // --- Main Container ---
  const mainContainer = document.createElement('main');
  mainContainer.className = 'cd-container';

  const breadcrumb = document.createElement('div');
  breadcrumb.className = 'cd-breadcrumb';

  const pageHead = document.createElement('div');
  pageHead.className = 'cd-page-head';

  const h1 = document.createElement('h1');
  h1.className = 'cd-h1';

  const lead = document.createElement('p');
  lead.className = 'cd-lead';

  pageHead.append(h1, lead);

  const layout = document.createElement('div');
  layout.className = 'cd-layout';

  const mainCol = document.createElement('div');
  mainCol.className = 'cd-main';

  // --- Tab 1: Standard Calculator + History Tape ---
  const stdPanel = document.createElement('section');
  stdPanel.className = 'cd-std-split';
  stdPanel.setAttribute('aria-label', 'Standard Calculator');

  const calcCard = document.createElement('div');
  calcCard.className = 'calc-card';
  calcCard.setAttribute('role', 'application');
  calcCard.setAttribute('aria-label', 'Standard Calculator Keypad');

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

  const renderCalculator = (): void => {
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

  // History Card
  const historyCard = document.createElement('div');
  historyCard.className = 'cd-history-card';

  const historyHead = document.createElement('div');
  historyHead.className = 'cd-card-head';

  const historyTitle = document.createElement('h2');
  historyTitle.className = 'cd-card-title';
  historyTitle.textContent = 'History';

  const historyClearBtn = document.createElement('button');
  historyClearBtn.type = 'button';
  historyClearBtn.className = 'cd-link-btn';
  historyClearBtn.textContent = 'Clear';
  historyClearBtn.addEventListener('click', () => {
    historyClearBtn.blur();
    history = [];
    renderHistory();
  });

  historyHead.append(historyTitle, historyClearBtn);

  const historyList = document.createElement('div');
  historyList.className = 'cd-history-list';

  const renderHistory = (): void => {
    historyList.innerHTML = '';
    historyClearBtn.disabled = history.length === 0;

    if (history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cd-history-empty';
      empty.textContent = 'Evaluated calculations appear here. Click any item to reuse its result.';
      historyList.appendChild(empty);
      return;
    }

    for (const item of history) {
      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = 'cd-history-item';

      const exprSpan = document.createElement('span');
      exprSpan.className = 'cd-history-expr';
      exprSpan.textContent = item.expr;

      const resSpan = document.createElement('span');
      resSpan.className = 'cd-history-res';
      resSpan.textContent = item.result;

      rowBtn.append(exprSpan, resSpan);
      rowBtn.addEventListener('click', () => {
        rowBtn.blur();
        state = {
          ...createCalculatorState(),
          display: item.result,
          justEvaluated: true,
          isStandaloneEntry: false,
        };
        renderCalculator();
      });

      historyList.appendChild(rowBtn);
    }
  };

  historyCard.append(historyHead, historyList);

  const handleEvaluate = (): void => {
    const result = evaluate(state);
    state = result.state;
    renderCalculator();

    if (result.unlocked) {
      // NEVER log the unlock sequence in History
      opts.onUnlock();
      return;
    }

    if (!result.state.isError && result.state.expression) {
      history.unshift({
        expr: result.state.expression,
        result: result.state.display,
      });
      if (history.length > MAX_HISTORY) {
        history.length = MAX_HISTORY;
      }
      renderHistory();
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

    btn.addEventListener('click', (e) => {
      // Keep focus after a Space/Enter press (detail 0) so a keyboard user can press it again
      if (e.detail > 0) btn.blur();
      switch (spec.action) {
        case 'clear':
          state = clearEntryOrAll(state);
          renderCalculator();
          break;
        case 'sign':
          state = toggleSign(state);
          renderCalculator();
          break;
        case 'percent':
          state = inputPercent(state);
          renderCalculator();
          break;
        case 'operator':
          if (spec.value) {
            state = inputOperator(state, spec.value as CalculatorOperator);
            renderCalculator();
          }
          break;
        case 'digit':
          if (spec.value) {
            state = inputDigit(state, spec.value);
            renderCalculator();
          }
          break;
        case 'decimal':
          state = inputDecimal(state);
          renderCalculator();
          break;
        case 'equals':
          handleEvaluate();
          break;
      }
    });

    grid.appendChild(btn);
  }

  calcCard.append(displayWrap, grid);
  stdPanel.append(calcCard, historyCard);

  // --- Tab 2: Unit Converter ---
  const converterPanel = document.createElement('section');
  converterPanel.className = 'cd-tool-card';
  converterPanel.setAttribute('aria-label', 'Unit Converter');

  let unitCategory: UnitCategory = 'length';
  const defaultUnitPairs: Record<UnitCategory, [string, string]> = {
    length: ['km', 'mi'],
    weight: ['kg', 'lb'],
    temperature: ['C', 'F'],
    data: ['GB', 'MB'],
  };

  const convSubtabs = document.createElement('div');
  convSubtabs.className = 'cd-subtabs';

  const convSubtabBtns = new Map<UnitCategory, HTMLButtonElement>();

  const convGrid = document.createElement('div');
  convGrid.className = 'cd-form-grid';

  const convValField = document.createElement('div');
  convValField.className = 'cd-field';
  const convValLabel = document.createElement('label');
  convValLabel.className = 'cd-label';
  convValLabel.textContent = 'Value';
  convValLabel.htmlFor = 'cd-conv-value';
  const convValInput = document.createElement('input');
  convValInput.id = 'cd-conv-value';
  convValInput.type = 'number';
  convValInput.step = 'any';
  convValInput.className = 'cd-input';
  convValInput.value = '10';
  convValField.append(convValLabel, convValInput);

  const convFromField = document.createElement('div');
  convFromField.className = 'cd-field';
  const convFromLabel = document.createElement('label');
  convFromLabel.className = 'cd-label';
  convFromLabel.textContent = 'From';
  convFromLabel.htmlFor = 'cd-conv-from';
  const convFromSelect = document.createElement('select');
  convFromSelect.id = 'cd-conv-from';
  convFromSelect.className = 'cd-select';
  convFromField.append(convFromLabel, convFromSelect);

  const convSwapBtn = document.createElement('button');
  convSwapBtn.type = 'button';
  convSwapBtn.className = 'cd-swap-btn';
  convSwapBtn.textContent = '⇄';
  convSwapBtn.title = 'Swap units';
  convSwapBtn.setAttribute('aria-label', 'Swap units');

  const convToField = document.createElement('div');
  convToField.className = 'cd-field';
  const convToLabel = document.createElement('label');
  convToLabel.className = 'cd-label';
  convToLabel.textContent = 'To';
  convToLabel.htmlFor = 'cd-conv-to';
  const convToSelect = document.createElement('select');
  convToSelect.id = 'cd-conv-to';
  convToSelect.className = 'cd-select';
  convToField.append(convToLabel, convToSelect);

  convGrid.append(convValField, convFromField, convSwapBtn, convToField);

  const convResultBox = document.createElement('div');
  convResultBox.className = 'cd-result-box';
  const convResultLabel = document.createElement('div');
  convResultLabel.className = 'cd-result-label';
  convResultLabel.textContent = 'Converted Result';
  const convResultValue = document.createElement('div');
  convResultValue.className = 'cd-result-value';
  const convResultNote = document.createElement('div');
  convResultNote.className = 'cd-result-note';
  convResultBox.append(convResultLabel, convResultValue, convResultNote);

  const updateConverterOutput = (): void => {
    const val = parseInputNumber(convValInput.value);
    const fromId = convFromSelect.value;
    const toId = convToSelect.value;
    const units = UNITS_BY_CATEGORY[unitCategory];
    const fromDef = units.find((u) => u.id === fromId);
    const toDef = units.find((u) => u.id === toId);
    const converted = convertUnit(val, unitCategory, fromId, toId);

    if (!Number.isFinite(converted)) {
      convResultValue.textContent = '—';
      convResultNote.textContent = 'Enter a valid number to convert.';
      return;
    }

    const formatted = formatToolNumber(converted);
    const toSym = toDef?.symbol ?? toId;
    const fromSym = fromDef?.symbol ?? fromId;
    convResultValue.textContent = `${formatted} ${toSym}`;
    convResultNote.textContent = `${formatToolNumber(val)} ${fromSym} = ${formatted} ${toSym}`;
  };

  const populateUnitOptions = (cat: UnitCategory): void => {
    unitCategory = cat;
    for (const [id, btn] of convSubtabBtns.entries()) {
      btn.classList.toggle('is-active', id === cat);
    }
    const units = UNITS_BY_CATEGORY[cat];
    convFromSelect.innerHTML = '';
    convToSelect.innerHTML = '';
    for (const u of units) {
      const opt1 = document.createElement('option');
      opt1.value = u.id;
      opt1.textContent = u.label;
      convFromSelect.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = u.id;
      opt2.textContent = u.label;
      convToSelect.appendChild(opt2);
    }
    const [defFrom, defTo] = defaultUnitPairs[cat];
    convFromSelect.value = defFrom;
    convToSelect.value = defTo;
    updateConverterOutput();
  };

  for (const cat of UNIT_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cd-subtab';
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      btn.blur();
      populateUnitOptions(cat.id);
    });
    convSubtabBtns.set(cat.id, btn);
    convSubtabs.appendChild(btn);
  }

  convValInput.addEventListener('input', updateConverterOutput);
  convFromSelect.addEventListener('change', updateConverterOutput);
  convToSelect.addEventListener('change', updateConverterOutput);
  convSwapBtn.addEventListener('click', () => {
    convSwapBtn.blur();
    const prevFrom = convFromSelect.value;
    convFromSelect.value = convToSelect.value;
    convToSelect.value = prevFrom;
    updateConverterOutput();
  });

  converterPanel.append(convSubtabs, convGrid, convResultBox);
  populateUnitOptions('length');

  // --- Tab 3: Percentage Calculator (3 Modes) ---
  const percentagePanel = document.createElement('section');
  percentagePanel.className = 'cd-tool-card';
  percentagePanel.setAttribute('aria-label', 'Percentage Calculator');

  const pctStack = document.createElement('div');
  pctStack.className = 'cd-pct-stack';

  // Mode 1: What is X% of Y?
  const createPctRow = (
    heading: string,
    idPrefix: string,
    labelA: string,
    defaultA: string,
    labelB: string,
    defaultB: string,
    compute: (a: number, b: number) => { value: string; note: string }
  ): HTMLElement => {
    const row = document.createElement('div');
    row.className = 'cd-pct-row';

    const titleEl = document.createElement('h2');
    titleEl.className = 'cd-card-title';
    titleEl.textContent = heading;

    const formGrid = document.createElement('div');
    formGrid.className = 'cd-form-grid';

    const fieldA = document.createElement('div');
    fieldA.className = 'cd-field';
    const lblA = document.createElement('label');
    lblA.className = 'cd-label';
    lblA.textContent = labelA;
    lblA.htmlFor = `${idPrefix}-a`;
    const inpA = document.createElement('input');
    inpA.id = `${idPrefix}-a`;
    inpA.type = 'number';
    inpA.step = 'any';
    inpA.className = 'cd-input';
    inpA.value = defaultA;
    fieldA.append(lblA, inpA);

    const fieldB = document.createElement('div');
    fieldB.className = 'cd-field';
    const lblB = document.createElement('label');
    lblB.className = 'cd-label';
    lblB.textContent = labelB;
    lblB.htmlFor = `${idPrefix}-b`;
    const inpB = document.createElement('input');
    inpB.id = `${idPrefix}-b`;
    inpB.type = 'number';
    inpB.step = 'any';
    inpB.className = 'cd-input';
    inpB.value = defaultB;
    fieldB.append(lblB, inpB);

    formGrid.append(fieldA, fieldB);

    const resBox = document.createElement('div');
    resBox.className = 'cd-result-box';
    const resLabel = document.createElement('div');
    resLabel.className = 'cd-result-label';
    resLabel.textContent = 'Result';
    const resVal = document.createElement('div');
    resVal.className = 'cd-result-value';
    const resNote = document.createElement('div');
    resNote.className = 'cd-result-note';
    resBox.append(resLabel, resVal, resNote);

    const update = (): void => {
      const a = parseInputNumber(inpA.value);
      const b = parseInputNumber(inpB.value);
      const out = compute(a, b);
      resVal.textContent = out.value;
      resNote.textContent = out.note;
    };

    inpA.addEventListener('input', update);
    inpB.addEventListener('input', update);
    update();

    row.append(titleEl, formGrid, resBox);
    return row;
  };

  pctStack.append(
    createPctRow(
      'What is X% of Y?',
      'cd-pct-of',
      'Percentage (%)',
      '15',
      'Total Value',
      '240',
      (pct, total) => {
        const res = percentOf(pct, total);
        if (!Number.isFinite(res)) {
          return { value: '—', note: 'Enter both numbers to calculate.' };
        }
        return {
          value: formatToolNumber(res),
          note: `${formatToolNumber(pct)}% of ${formatToolNumber(total)} = ${formatToolNumber(res)}`,
        };
      }
    ),
    createPctRow(
      'X is what % of Y?',
      'cd-what-pct',
      'Part (X)',
      '45',
      'Whole (Y)',
      '180',
      (part, whole) => {
        const res = whatPercentOf(part, whole);
        if (!Number.isFinite(res)) {
          return { value: '—', note: whole === 0 ? 'Whole value cannot be zero.' : 'Enter both numbers.' };
        }
        return {
          value: `${formatToolNumber(res, 2)}%`,
          note: `${formatToolNumber(part)} is ${formatToolNumber(res, 2)}% of ${formatToolNumber(whole)}`,
        };
      }
    ),
    createPctRow(
      'Percentage Change (from X to Y)',
      'cd-pct-chg',
      'Initial Value (X)',
      '120',
      'New Value (Y)',
      '150',
      (fromVal, toVal) => {
        const res = percentChange(fromVal, toVal);
        if (!Number.isFinite(res)) {
          return { value: '—', note: fromVal === 0 ? 'Initial value cannot be zero.' : 'Enter both numbers.' };
        }
        const sign = res > 0 ? '+' : '';
        const direction = res > 0 ? 'increase' : res < 0 ? 'decrease' : 'no change';
        return {
          value: `${sign}${formatToolNumber(res, 2)}%`,
          note: `${formatToolNumber(fromVal)} → ${formatToolNumber(toVal)} (${direction})`,
        };
      }
    )
  );

  percentagePanel.appendChild(pctStack);

  // --- Tab 4: Discount & Margin Calculator ---
  const marginPanel = document.createElement('section');
  marginPanel.className = 'cd-tool-card';
  marginPanel.setAttribute('aria-label', 'Discount and Margin Calculator');

  let marginMode: 'discount' | 'margin' = 'discount';

  const marginSubtabs = document.createElement('div');
  marginSubtabs.className = 'cd-subtabs';

  const discountTabBtn = document.createElement('button');
  discountTabBtn.type = 'button';
  discountTabBtn.className = 'cd-subtab is-active';
  discountTabBtn.textContent = 'Discount';

  const profitTabBtn = document.createElement('button');
  profitTabBtn.type = 'button';
  profitTabBtn.className = 'cd-subtab';
  profitTabBtn.textContent = 'Profit Margin';

  marginSubtabs.append(discountTabBtn, profitTabBtn);

  // Discount sub-form
  const discountBody = document.createElement('div');
  const discGrid = document.createElement('div');
  discGrid.className = 'cd-form-grid';

  const discPriceField = document.createElement('div');
  discPriceField.className = 'cd-field';
  const discPriceLabel = document.createElement('label');
  discPriceLabel.className = 'cd-label';
  discPriceLabel.textContent = 'Original Price';
  discPriceLabel.htmlFor = 'cd-disc-price';
  const discPriceInput = document.createElement('input');
  discPriceInput.id = 'cd-disc-price';
  discPriceInput.type = 'number';
  discPriceInput.step = 'any';
  discPriceInput.className = 'cd-input';
  discPriceInput.value = '120';
  discPriceField.append(discPriceLabel, discPriceInput);

  const discPctField = document.createElement('div');
  discPctField.className = 'cd-field';
  const discPctLabel = document.createElement('label');
  discPctLabel.className = 'cd-label';
  discPctLabel.textContent = 'Discount (%)';
  discPctLabel.htmlFor = 'cd-disc-pct';
  const discPctInput = document.createElement('input');
  discPctInput.id = 'cd-disc-pct';
  discPctInput.type = 'number';
  discPctInput.step = 'any';
  discPctInput.className = 'cd-input';
  discPctInput.value = '25';
  discPctField.append(discPctLabel, discPctInput);

  discGrid.append(discPriceField, discPctField);

  const discResBox = document.createElement('div');
  discResBox.className = 'cd-result-box';
  const discResLabel = document.createElement('div');
  discResLabel.className = 'cd-result-label';
  discResLabel.textContent = 'Final Price';
  const discResVal = document.createElement('div');
  discResVal.className = 'cd-result-value';
  const discResNote = document.createElement('div');
  discResNote.className = 'cd-result-note';
  discResBox.append(discResLabel, discResVal, discResNote);

  const updateDiscount = (): void => {
    const price = parseInputNumber(discPriceInput.value);
    const pct = parseInputNumber(discPctInput.value);
    const out = computeDiscount(price, pct);
    if (!Number.isFinite(out.finalPrice)) {
      discResVal.textContent = '—';
      discResNote.textContent = 'Enter a non-negative price and discount percentage.';
      return;
    }
    discResVal.textContent = formatToolNumber(out.finalPrice, 2);
    discResNote.textContent = `You save ${formatToolNumber(out.savings, 2)} (${formatToolNumber(pct, 2)}% off)`;
  };
  discPriceInput.addEventListener('input', updateDiscount);
  discPctInput.addEventListener('input', updateDiscount);
  updateDiscount();

  discountBody.append(discGrid, discResBox);

  // Profit Margin sub-form
  const profitBody = document.createElement('div');
  profitBody.hidden = true;
  const profGrid = document.createElement('div');
  profGrid.className = 'cd-form-grid';

  const profCostField = document.createElement('div');
  profCostField.className = 'cd-field';
  const profCostLabel = document.createElement('label');
  profCostLabel.className = 'cd-label';
  profCostLabel.textContent = 'Cost';
  profCostLabel.htmlFor = 'cd-prof-cost';
  const profCostInput = document.createElement('input');
  profCostInput.id = 'cd-prof-cost';
  profCostInput.type = 'number';
  profCostInput.step = 'any';
  profCostInput.className = 'cd-input';
  profCostInput.value = '60';
  profCostField.append(profCostLabel, profCostInput);

  const profRevField = document.createElement('div');
  profRevField.className = 'cd-field';
  const profRevLabel = document.createElement('label');
  profRevLabel.className = 'cd-label';
  profRevLabel.textContent = 'Revenue';
  profRevLabel.htmlFor = 'cd-prof-rev';
  const profRevInput = document.createElement('input');
  profRevInput.id = 'cd-prof-rev';
  profRevInput.type = 'number';
  profRevInput.step = 'any';
  profRevInput.className = 'cd-input';
  profRevInput.value = '100';
  profRevField.append(profRevLabel, profRevInput);

  profGrid.append(profCostField, profRevField);

  const profResBox = document.createElement('div');
  profResBox.className = 'cd-result-box';
  const profResLabel = document.createElement('div');
  profResLabel.className = 'cd-result-label';
  profResLabel.textContent = 'Gross Margin';
  const profResVal = document.createElement('div');
  profResVal.className = 'cd-result-value';
  const profResNote = document.createElement('div');
  profResNote.className = 'cd-result-note';
  profResBox.append(profResLabel, profResVal, profResNote);

  const updateMargin = (): void => {
    const cost = parseInputNumber(profCostInput.value);
    const rev = parseInputNumber(profRevInput.value);
    const out = computeMargin(cost, rev);
    if (!Number.isFinite(out.profit)) {
      profResVal.textContent = '—';
      profResNote.textContent = 'Enter both cost and revenue.';
      return;
    }
    const marginStr = Number.isFinite(out.marginPct) ? `${formatToolNumber(out.marginPct, 2)}%` : '—';
    const markupStr = Number.isFinite(out.markupPct) ? `${formatToolNumber(out.markupPct, 2)}%` : '—';
    profResVal.textContent = marginStr;
    profResNote.textContent = `Profit: ${formatToolNumber(out.profit, 2)} · Markup: ${markupStr}`;
  };
  profCostInput.addEventListener('input', updateMargin);
  profRevInput.addEventListener('input', updateMargin);
  updateMargin();

  profitBody.append(profGrid, profResBox);

  const setMarginMode = (mode: 'discount' | 'margin'): void => {
    marginMode = mode;
    discountTabBtn.classList.toggle('is-active', marginMode === 'discount');
    profitTabBtn.classList.toggle('is-active', marginMode === 'margin');
    discountBody.hidden = marginMode !== 'discount';
    profitBody.hidden = marginMode !== 'margin';
  };

  discountTabBtn.addEventListener('click', () => {
    discountTabBtn.blur();
    setMarginMode('discount');
  });
  profitTabBtn.addEventListener('click', () => {
    profitTabBtn.blur();
    setMarginMode('margin');
  });

  marginPanel.append(marginSubtabs, discountBody, profitBody);

  // --- Reference Row (Keyboard Shortcuts & Common Formulas) ---
  const refGrid = document.createElement('div');
  refGrid.className = 'cd-ref-grid';

  const shortcutsCard = document.createElement('div');
  shortcutsCard.className = 'cd-side-card';
  shortcutsCard.innerHTML = `
    <h2 class="cd-card-title">Keyboard Shortcuts</h2>
    <table class="cd-table">
      <tbody>
        <tr><td>Digits &amp; Decimal</td><td>0–9, .</td></tr>
        <tr><td>Operators</td><td>+ &nbsp;− &nbsp;* &nbsp;/ &nbsp;%</td></tr>
        <tr><td>Evaluate</td><td>Enter or =</td></tr>
        <tr><td>Delete Digit</td><td>Backspace</td></tr>
        <tr><td>All Clear</td><td>Esc</td></tr>
      </tbody>
    </table>
  `;

  const formulasCard = document.createElement('div');
  formulasCard.className = 'cd-side-card';
  formulasCard.innerHTML = `
    <h2 class="cd-card-title">Common Formulas</h2>
    <table class="cd-table">
      <tbody>
        <tr><td>Percentage</td><td>(Part ÷ Whole) × 100</td></tr>
        <tr><td>Gross Margin</td><td>(Rev − Cost) ÷ Rev</td></tr>
        <tr><td>Celsius to °F</td><td>(°C × 9/5) + 32</td></tr>
        <tr><td>Discounted</td><td>Price × (1 − %/100)</td></tr>
      </tbody>
    </table>
  `;

  refGrid.append(shortcutsCard, formulasCard);

  mainCol.append(stdPanel, converterPanel, percentagePanel, marginPanel, refGrid);

  // --- Right Sidebar ---
  const sidebar = document.createElement('aside');
  sidebar.className = 'cd-sidebar';
  sidebar.setAttribute('aria-label', 'Tools and Quick Reference');

  const popularCard = document.createElement('div');
  popularCard.className = 'cd-side-card';
  const popTitle = document.createElement('h2');
  popTitle.className = 'cd-card-title';
  popTitle.textContent = 'Popular Calculators';
  const sideList = document.createElement('div');
  sideList.className = 'cd-side-list';

  const sideLinks = new Map<ToolTabId, HTMLButtonElement>();
  for (const meta of TOOL_TABS) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'cd-side-link';
    link.textContent = meta.title;
    link.addEventListener('click', () => {
      link.blur();
      setActiveTab(meta.id);
      container.scrollTop = 0;
    });
    sideLinks.set(meta.id, link);
    sideList.appendChild(link);
  }
  popularCard.append(popTitle, sideList);

  const quickTableCard = document.createElement('div');
  quickTableCard.className = 'cd-side-card';
  quickTableCard.innerHTML = `
    <h2 class="cd-card-title">Quick Conversion Table</h2>
    <table class="cd-table">
      <tbody>
        <tr><td>1 inch</td><td>2.54 cm</td></tr>
        <tr><td>1 pound</td><td>0.4536 kg</td></tr>
        <tr><td>1 mile</td><td>1.6093 km</td></tr>
        <tr><td>0 °C</td><td>32 °F</td></tr>
        <tr><td>100 °C</td><td>212 °F</td></tr>
        <tr><td>1 GB</td><td>1,024 MB</td></tr>
      </tbody>
    </table>
  `;

  const privacyCard = document.createElement('div');
  privacyCard.className = 'cd-side-card';
  privacyCard.innerHTML = `
    <div class="cd-privacy-badge">100% Client-Side</div>
    <p class="cd-result-note">All calculations and conversions run locally in your browser. No inputs or history are transmitted to any server.</p>
  `;

  sidebar.append(popularCard, quickTableCard, privacyCard);

  layout.append(mainCol, sidebar);
  mainContainer.append(breadcrumb, pageHead, layout);

  // --- Footer ---
  const footer = document.createElement('footer');
  footer.className = 'cd-footer';

  const footerInner = document.createElement('div');
  footerInner.className = 'cd-footer-inner';

  const copyright = document.createElement('span');
  copyright.textContent = '© 2026 CalcDesk · Free browser-based math & conversion utilities';

  const footerLinks = document.createElement('div');
  footerLinks.className = 'cd-footer-links';

  for (const meta of TOOL_TABS) {
    const fBtn = document.createElement('button');
    fBtn.type = 'button';
    fBtn.className = 'cd-link-btn';
    fBtn.textContent = meta.navLabel;
    fBtn.addEventListener('click', () => {
      fBtn.blur();
      setActiveTab(meta.id);
      container.scrollTop = 0;
    });
    footerLinks.appendChild(fBtn);
  }

  footerInner.append(copyright, footerLinks);
  footer.appendChild(footerInner);

  page.append(header, mainContainer, footer);

  // --- Tab Switching ---
  const panels: Record<ToolTabId, HTMLElement> = {
    standard: stdPanel,
    converter: converterPanel,
    percentage: percentagePanel,
    margin: marginPanel,
  };

  function setActiveTab(tab: ToolTabId): void {
    activeTab = tab;
    const meta = TOOL_TABS.find((t) => t.id === tab) ?? TOOL_TABS[0];

    breadcrumb.textContent = `Home › Math Tools › ${meta.title}`;
    h1.textContent = meta.title;
    lead.textContent = meta.lead;

    for (const [id, panel] of Object.entries(panels) as Array<[ToolTabId, HTMLElement]>) {
      panel.hidden = id !== tab;
    }

    for (const [id, btn] of navButtons.entries()) {
      btn.classList.toggle('is-active', id === tab);
      btn.setAttribute('aria-current', id === tab ? 'page' : 'false');
    }

    for (const [id, link] of sideLinks.entries()) {
      link.classList.toggle('is-active', id === tab);
    }
  }

  container.innerHTML = '';
  container.appendChild(page);
  setActiveTab('standard');
  renderCalculator();
  renderHistory();

  // --- Refined Capture-Phase Keyboard Shield ---
  /** Mouse clicks blur their button, so a focused one was reached with Tab */
  const isButtonPress = (e: KeyboardEvent): boolean =>
    (e.key === 'Enter' || e.key === ' ') &&
    e.target instanceof HTMLButtonElement &&
    container.contains(e.target);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (!opts.isLocked()) return;

    // Always block events from leaking to any paused game underneath
    e.stopImmediatePropagation();

    // Allow native typing inside converter/percentage/margin inputs or non-standard tabs
    if (activeTab !== 'standard' || isFormControl(e.target)) {
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    const key = e.key;
    if (!CALC_KEYS.has(key)) {
      return;
    }
    if (isButtonPress(e)) {
      return;
    }
    // Typing a calculation takes over from a focused button, so Enter then evaluates
    if (e.target instanceof HTMLButtonElement) {
      e.target.blur();
    }

    e.preventDefault();

    if (key >= '0' && key <= '9') {
      state = inputDigit(state, key);
      renderCalculator();
      return;
    }

    switch (key) {
      case '.':
        state = inputDecimal(state);
        renderCalculator();
        break;
      case '+':
      case '-':
      case '*':
      case '/':
        state = inputOperator(state, key);
        renderCalculator();
        break;
      case '%':
        state = inputPercent(state);
        renderCalculator();
        break;
      case 'Enter':
      case '=':
        handleEvaluate();
        break;
      case 'Backspace':
        state = backspace(state);
        renderCalculator();
        break;
      case 'Escape':
        state = clearAll();
        renderCalculator();
        break;
      case ' ':
        break;
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (!opts.isLocked()) return;

    e.stopImmediatePropagation();

    if (activeTab !== 'standard' || isFormControl(e.target)) {
      return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey && CALC_KEYS.has(e.key) && !isButtonPress(e)) {
      e.preventDefault();
    }
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);

  return {
    reset: () => {
      state = createCalculatorState();
      setActiveTab('standard');
      renderCalculator();
      container.scrollTop = 0;
    },
    destroy: () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      unsubTheme();
      container.innerHTML = '';
    },
  };
}
