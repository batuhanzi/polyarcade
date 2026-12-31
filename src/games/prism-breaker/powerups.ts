import type { PowerUpType } from './bricks';
import { t, type Text } from './tr';

/** Filled shapes in a 16 x 16 box, drawn on the falling power-ups and shown in the HUD */
export const POWERUP_ICONS: Record<PowerUpType, string> = {
  // Three balls
  M: 'M8 1.2a3 3 0 1 1 0 6a3 3 0 1 1 0-6zM4 8.4a3 3 0 1 1 0 6a3 3 0 1 1 0-6zM12 8.4a3 3 0 1 1 0 6a3 3 0 1 1 0-6z',
  // An arrow to both sides
  W: 'M0 8L5 3V6.6H11V3L16 8L11 13V9.4H5V13z',
  // An arrow up through a bar
  P: 'M8 0L12.6 5.6H9.4V15.5H6.6V5.6H3.4zM0 8.6H5.2V11.4H0zM10.8 8.6H16V11.4H10.8z',
  // A bolt
  L: 'M10 0L2.6 9H7L5.8 16L13.4 6.6H8.8z',
};

export const POWERUP_NAMES: Record<PowerUpType, Text> = {
  M: 'Multi-ball',
  W: 'Wide paddle',
  P: 'Piercing',
  L: 'Laser',
};

export function explainPowerUp(type: PowerUpType, touch: boolean): string {
  switch (type) {
    case 'M':
      return t('Multi-ball: two more balls');
    case 'W':
      return t('Wide paddle: catches more');
    case 'P':
      return t('Piercing: balls fly through prisms');
    case 'L':
      return touch ? t('Laser: tap or hold to fire') : t('Laser: click or Space to fire');
  }
}

export interface PrismSave {
  /** Power-ups that have been explained once */
  explained: PowerUpType[];
}

export function readSave(raw: unknown): PrismSave {
  const list = (raw as { explained?: unknown } | null)?.explained;
  if (!Array.isArray(list)) return { explained: [] };
  return { explained: (['M', 'W', 'P', 'L'] as const).filter((type) => list.includes(type)) };
}
