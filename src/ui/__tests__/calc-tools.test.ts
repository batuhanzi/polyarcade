import { describe, expect, it } from 'vitest';
import {
  computeDiscount,
  computeMargin,
  convertUnit,
  formatToolNumber,
  percentChange,
  percentOf,
  whatPercentOf,
} from '../calc-tools';

describe('calc-tools unit conversion', () => {
  it('converts Length units accurately', () => {
    expect(convertUnit(10, 'length', 'km', 'mi')).toBeCloseTo(6.213712, 5);
    expect(convertUnit(1, 'length', 'in', 'cm')).toBeCloseTo(2.54, 6);
    expect(convertUnit(1, 'length', 'ft', 'in')).toBeCloseTo(12, 6);
    expect(convertUnit(1, 'length', 'yd', 'ft')).toBeCloseTo(3, 6);
    expect(convertUnit(2500, 'length', 'mm', 'm')).toBeCloseTo(2.5, 6);
    expect(convertUnit(42, 'length', 'm', 'm')).toBe(42);
  });

  it('converts Weight units accurately', () => {
    expect(convertUnit(1, 'weight', 'lb', 'kg')).toBeCloseTo(0.45359237, 6);
    expect(convertUnit(1, 'weight', 'lb', 'oz')).toBeCloseTo(16, 6);
    expect(convertUnit(2.5, 'weight', 'kg', 'g')).toBeCloseTo(2500, 6);
    expect(convertUnit(500, 'weight', 'mg', 'g')).toBeCloseTo(0.5, 6);
  });

  it('converts Temperature units accurately including -40°C === -40°F', () => {
    expect(convertUnit(-40, 'temperature', 'C', 'F')).toBeCloseTo(-40, 6);
    expect(convertUnit(-40, 'temperature', 'F', 'C')).toBeCloseTo(-40, 6);
    expect(convertUnit(0, 'temperature', 'C', 'F')).toBeCloseTo(32, 6);
    expect(convertUnit(100, 'temperature', 'C', 'F')).toBeCloseTo(212, 6);
    expect(convertUnit(0, 'temperature', 'C', 'K')).toBeCloseTo(273.15, 6);
    expect(convertUnit(373.15, 'temperature', 'K', 'F')).toBeCloseTo(212, 6);
  });

  it('converts Data units accurately (1024-based)', () => {
    expect(convertUnit(1, 'data', 'GB', 'MB')).toBe(1024);
    expect(convertUnit(1, 'data', 'KB', 'B')).toBe(1024);
    expect(convertUnit(1, 'data', 'TB', 'GB')).toBe(1024);
    expect(convertUnit(2048, 'data', 'MB', 'GB')).toBe(2);
  });

  it('handles NaN, Infinity, and unknown units safely', () => {
    expect(Number.isNaN(convertUnit(Number.NaN, 'length', 'm', 'km'))).toBe(true);
    expect(Number.isNaN(convertUnit(Number.POSITIVE_INFINITY, 'weight', 'g', 'kg'))).toBe(true);
    expect(Number.isNaN(convertUnit(10, 'length', 'furlong', 'm'))).toBe(true);
    expect(Number.isNaN(convertUnit(10, 'temperature', 'C', 'R'))).toBe(true);
  });
});

describe('calc-tools formatting & percentage helpers', () => {
  it('formats numbers cleanly and handles non-finite inputs', () => {
    expect(formatToolNumber(6.21371192)).toBe('6.213712');
    expect(formatToolNumber(36.0)).toBe('36');
    expect(formatToolNumber(-0)).toBe('0');
    expect(formatToolNumber(Number.NaN)).toBe('—');
    expect(formatToolNumber(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatToolNumber(2.5e13)).toBe('2.5e+13');
    expect(formatToolNumber(5e-8)).toBe('5e-8');
  });

  it('computes percentOf, whatPercentOf, and percentChange safely', () => {
    expect(percentOf(15, 240)).toBeCloseTo(36, 6);
    expect(whatPercentOf(45, 180)).toBeCloseTo(25, 6);
    expect(percentChange(120, 150)).toBeCloseTo(25, 6);
    expect(percentChange(200, 150)).toBeCloseTo(-25, 6);

    // Divide-by-zero & NaN safety
    expect(Number.isNaN(whatPercentOf(10, 0))).toBe(true);
    expect(Number.isNaN(percentChange(0, 50))).toBe(true);
    expect(Number.isNaN(percentOf(Number.NaN, 100))).toBe(true);
  });
});

describe('calc-tools discount & margin helpers', () => {
  it('computes discount finalPrice and savings', () => {
    const res = computeDiscount(120, 25);
    expect(res.savings).toBeCloseTo(30, 6);
    expect(res.finalPrice).toBeCloseTo(90, 6);

    const invalid = computeDiscount(-50, 10);
    expect(Number.isNaN(invalid.finalPrice)).toBe(true);
    expect(Number.isNaN(invalid.savings)).toBe(true);
  });

  it('computes profit margin and markup with zero-division safety', () => {
    const res = computeMargin(60, 100);
    expect(res.profit).toBeCloseTo(40, 6);
    expect(res.marginPct).toBeCloseTo(40, 6);
    expect(res.markupPct).toBeCloseTo(66.666667, 5);

    const zeroRev = computeMargin(50, 0);
    expect(zeroRev.profit).toBe(-50);
    expect(Number.isNaN(zeroRev.marginPct)).toBe(true);
    expect(zeroRev.markupPct).toBe(-100);

    const zeroCost = computeMargin(0, 100);
    expect(zeroCost.profit).toBe(100);
    expect(zeroCost.marginPct).toBe(100);
    expect(Number.isNaN(zeroCost.markupPct)).toBe(true);
  });
});
