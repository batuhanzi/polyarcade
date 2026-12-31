import type { Text } from './tr';

export type ShapeType = 'circle' | 'triangle' | 'square' | 'diamond';
export type ShapeIndex = 0 | 1 | 2 | 3;
export type ColorIndex = 0 | 1 | 2 | 3;
export type SortMode = 'value' | 'shape' | 'color';

export interface Card {
  readonly id: string;
  readonly shape: ShapeType;
  readonly shapeIndex: ShapeIndex;
  readonly value: number;
  readonly colorIndex: ColorIndex;
}

export const SHAPES: readonly ShapeType[] = ['circle', 'triangle', 'square', 'diamond'] as const;

export const SHAPE_LABELS = {
  circle: 'Circle',
  triangle: 'Triangle',
  square: 'Square',
  diamond: 'Diamond',
} as const satisfies Record<ShapeType, Text>;

export const COLOR_LABELS: readonly [Text, Text, Text, Text] = [
  'Sky',
  'Violet',
  'Emerald',
  'Amber',
] as const;

export const DECK_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * Generates the exact 36-card Latin-square deck:
 * 4 Shapes (Circle, Triangle, Square, Diamond) × Values 1–9,
 * with colorIndex = (shapeIndex + value - 1) % 4.
 * Guarantees 9 of each Shape, 9 of each Color, and 4 of each Value.
 */
export function createDeck(): Card[] {
  const cards: Card[] = [];
  for (let s = 0; s < SHAPES.length; s++) {
    const shapeIndex = s as ShapeIndex;
    const shape = SHAPES[shapeIndex];
    for (const value of DECK_VALUES) {
      const colorIndex = ((shapeIndex + value - 1) % 4) as ColorIndex;
      cards.push({
        id: `${shape}-${value}`,
        shape,
        shapeIndex,
        value,
        colorIndex,
      });
    }
  }
  return cards;
}

const CARD_MAP: ReadonlyMap<string, Card> = new Map(
  createDeck().map((card) => [card.id, card])
);

export function getCardById(id: string): Card | undefined {
  return CARD_MAP.get(id);
}

/** Fisher-Yates shuffle returning a new array. */
export function shuffleCards(cards: readonly Card[], rng: () => number = Math.random): Card[] {
  const copy = cards.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export type CardPlace = 'deck' | 'hand' | 'gone';

/** Where each of the 36 cards is, by id. Cards in neither pile were played or discarded. */
export function getCardPlaces(
  drawPile: readonly Card[],
  hand: readonly Card[]
): Map<string, CardPlace> {
  const places = new Map<string, CardPlace>();
  for (const id of CARD_MAP.keys()) places.set(id, 'gone');
  for (const card of drawPile) places.set(card.id, 'deck');
  for (const card of hand) places.set(card.id, 'hand');
  return places;
}

export interface DrawResult {
  drawn: Card[];
  drawPile: Card[];
  discardPile: Card[];
  reshuffled: boolean;
}

/**
 * Draws up to `count` cards from `drawPile`.
 * If `drawPile` runs out mid-draw and `discardPile` is non-empty,
 * reshuffles `discardPile` into `drawPile` so the player can never softlock.
 */
export function drawCards(
  drawPile: readonly Card[],
  discardPile: readonly Card[],
  count: number,
  rng: () => number = Math.random
): DrawResult {
  let currentDraw = drawPile.slice();
  let currentDiscard = discardPile.slice();
  const drawn: Card[] = [];
  let reshuffled = false;

  for (let i = 0; i < count; i++) {
    if (currentDraw.length === 0) {
      if (currentDiscard.length === 0) {
        break;
      }
      currentDraw = shuffleCards(currentDiscard, rng);
      currentDiscard = [];
      reshuffled = true;
    }
    const next = currentDraw.pop();
    if (next) {
      drawn.push(next);
    }
  }

  return {
    drawn,
    drawPile: currentDraw,
    discardPile: currentDiscard,
    reshuffled,
  };
}

/** Sorts a hand according to the active sort mode without mutating input. */
export function sortCards(cards: readonly Card[], mode: SortMode): Card[] {
  const copy = cards.slice();
  copy.sort((a, b) => {
    if (mode === 'value') {
      if (b.value !== a.value) return b.value - a.value;
      if (a.shapeIndex !== b.shapeIndex) return a.shapeIndex - b.shapeIndex;
      return a.colorIndex - b.colorIndex;
    }
    if (mode === 'shape') {
      if (a.shapeIndex !== b.shapeIndex) return a.shapeIndex - b.shapeIndex;
      return b.value - a.value;
    }
    // mode === 'color'
    if (a.colorIndex !== b.colorIndex) return a.colorIndex - b.colorIndex;
    if (b.value !== a.value) return b.value - a.value;
    return a.shapeIndex - b.shapeIndex;
  });
  return copy;
}
