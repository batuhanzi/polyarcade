export type UnitCategory = 'length' | 'weight' | 'temperature' | 'data';

export interface UnitDef {
  id: string;
  label: string;
  symbol: string;
}

export const UNIT_CATEGORIES: readonly { id: UnitCategory; label: string }[] = [
  { id: 'length', label: 'Length' },
  { id: 'weight', label: 'Weight' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'data', label: 'Data' },
];

export const UNITS_BY_CATEGORY: Record<UnitCategory, readonly UnitDef[]> = {
  length: [
    { id: 'mm', label: 'Millimeters (mm)', symbol: 'mm' },
    { id: 'cm', label: 'Centimeters (cm)', symbol: 'cm' },
    { id: 'm', label: 'Meters (m)', symbol: 'm' },
    { id: 'km', label: 'Kilometers (km)', symbol: 'km' },
    { id: 'in', label: 'Inches (in)', symbol: 'in' },
    { id: 'ft', label: 'Feet (ft)', symbol: 'ft' },
    { id: 'yd', label: 'Yards (yd)', symbol: 'yd' },
    { id: 'mi', label: 'Miles (mi)', symbol: 'mi' },
  ],
  weight: [
    { id: 'mg', label: 'Milligrams (mg)', symbol: 'mg' },
    { id: 'g', label: 'Grams (g)', symbol: 'g' },
    { id: 'kg', label: 'Kilograms (kg)', symbol: 'kg' },
    { id: 'oz', label: 'Ounces (oz)', symbol: 'oz' },
    { id: 'lb', label: 'Pounds (lb)', symbol: 'lb' },
  ],
  temperature: [
    { id: 'C', label: 'Celsius (°C)', symbol: '°C' },
    { id: 'F', label: 'Fahrenheit (°F)', symbol: '°F' },
    { id: 'K', label: 'Kelvin (K)', symbol: 'K' },
  ],
  data: [
    { id: 'B', label: 'Bytes (B)', symbol: 'B' },
    { id: 'KB', label: 'Kilobytes (KB)', symbol: 'KB' },
    { id: 'MB', label: 'Megabytes (MB)', symbol: 'MB' },
    { id: 'GB', label: 'Gigabytes (GB)', symbol: 'GB' },
    { id: 'TB', label: 'Terabytes (TB)', symbol: 'TB' },
  ],
};

const LENGTH_TO_METERS: Record<string, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
};

const WEIGHT_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
};

const DATA_TO_BYTES: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
};

function normalizeZero(n: number): number {
  return Object.is(n, -0) || n === 0 ? 0 : n;
}

export function convertUnit(
  value: number,
  category: UnitCategory,
  fromUnit: string,
  toUnit: string
): number {
  if (!Number.isFinite(value)) return Number.NaN;

  if (category === 'temperature') {
    if (
      (fromUnit !== 'C' && fromUnit !== 'F' && fromUnit !== 'K') ||
      (toUnit !== 'C' && toUnit !== 'F' && toUnit !== 'K')
    ) {
      return Number.NaN;
    }
    if (fromUnit === toUnit) return normalizeZero(value);

    let celsius: number;
    if (fromUnit === 'C') {
      celsius = value;
    } else if (fromUnit === 'F') {
      celsius = ((value - 32) * 5) / 9;
    } else {
      celsius = value - 273.15;
    }

    let result: number;
    if (toUnit === 'C') {
      result = celsius;
    } else if (toUnit === 'F') {
      result = (celsius * 9) / 5 + 32;
    } else {
      result = celsius + 273.15;
    }
    return normalizeZero(result);
  }

  const table =
    category === 'length'
      ? LENGTH_TO_METERS
      : category === 'weight'
        ? WEIGHT_TO_GRAMS
        : DATA_TO_BYTES;

  const fromFactor = table[fromUnit];
  const toFactor = table[toUnit];
  if (fromFactor === undefined || toFactor === undefined) {
    return Number.NaN;
  }
  if (fromUnit === toUnit) return normalizeZero(value);

  return normalizeZero((value * fromFactor) / toFactor);
}

export function formatToolNumber(n: number, maxDecimals = 6): string {
  if (!Number.isFinite(n)) return '—';
  const clean = normalizeZero(n);
  const abs = Math.abs(clean);

  if (abs !== 0 && (abs >= 1e12 || abs < 1e-6)) {
    const [mantissa, exp] = clean.toExponential(4).split('e');
    const trimmed = mantissa.replace(/\.?0+$/, '');
    return `${trimmed}e${exp}`;
  }

  const rounded = Number(clean.toFixed(maxDecimals));
  const finalVal = normalizeZero(rounded);
  return String(finalVal);
}

export function percentOf(pct: number, total: number): number {
  if (!Number.isFinite(pct) || !Number.isFinite(total)) return Number.NaN;
  return normalizeZero((pct / 100) * total);
}

export function whatPercentOf(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole === 0) {
    return Number.NaN;
  }
  return normalizeZero((part / whole) * 100);
}

export function percentChange(fromVal: number, toVal: number): number {
  if (!Number.isFinite(fromVal) || !Number.isFinite(toVal) || fromVal === 0) {
    return Number.NaN;
  }
  return normalizeZero(((toVal - fromVal) / Math.abs(fromVal)) * 100);
}

export interface DiscountResult {
  finalPrice: number;
  savings: number;
}

export function computeDiscount(price: number, discountPct: number): DiscountResult {
  if (!Number.isFinite(price) || !Number.isFinite(discountPct) || price < 0 || discountPct < 0) {
    return { finalPrice: Number.NaN, savings: Number.NaN };
  }
  const savings = normalizeZero(price * (discountPct / 100));
  const finalPrice = normalizeZero(price - savings);
  return { finalPrice, savings };
}

export interface MarginResult {
  profit: number;
  marginPct: number;
  markupPct: number;
}

export function computeMargin(cost: number, revenue: number): MarginResult {
  if (!Number.isFinite(cost) || !Number.isFinite(revenue)) {
    return { profit: Number.NaN, marginPct: Number.NaN, markupPct: Number.NaN };
  }
  const profit = normalizeZero(revenue - cost);
  const marginPct = revenue === 0 ? Number.NaN : normalizeZero((profit / revenue) * 100);
  const markupPct = cost === 0 ? Number.NaN : normalizeZero((profit / cost) * 100);
  return { profit, marginPct, markupPct };
}
