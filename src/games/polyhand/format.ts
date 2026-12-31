import { formatFixed } from '../../core/i18n';

/** 2, 1.5 and 1.75: no more decimals than needed */
export function formatMult(m: number): string {
  if (Number.isInteger(m)) return String(m);
  return formatFixed(m, Number.isInteger(Math.round(m * 100) / 10) ? 1 : 2);
}
