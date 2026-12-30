import { formatBestWithUnit } from '../core/registry';
import { storage } from '../core/storage';
import type { GameMeta } from '../core/types';

/** The best score as the games page and the game list show it, or null if there is none. */
export function bestText(meta: GameMeta): string | null {
  const own = meta.describeBest?.(storage.loadState<unknown>(meta.id, null));
  if (own) return own;
  const best = storage.getBest(meta.id);
  return best === null ? null : formatBestWithUnit(meta, best);
}
