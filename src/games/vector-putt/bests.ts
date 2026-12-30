/** Fewest strokes per hole; null until the hole has been sunk once */
export type HoleBests = readonly (number | null)[];

/** Reads the saved bests. `limits` holds the stroke limit of each hole; anything else is dropped. */
export function readHoleBests(saved: unknown, limits: readonly number[]): HoleBests {
  const raw = (saved as { holeBests?: unknown } | null | undefined)?.holeBests;
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  return limits.map((limit, i) => {
    const best = list[i];
    return typeof best === 'number' && Number.isInteger(best) && best >= 1 && best <= limit
      ? best
      : null;
  });
}

/** The bests after sinking a hole, or null if this was no new best. */
export function withHoleBest(bests: HoleBests, index: number, strokes: number): HoleBests | null {
  const old = bests[index];
  if (old !== null && strokes >= old) return null;
  return bests.map((best, i) => (i === index ? strokes : best));
}
