import { MAX_LEVEL } from './game';
import { t } from './tr';

/** Finished games against one level: won, drawn, lost */
export type LevelRecord = [won: number, drawn: number, lost: number];

/** Reads the record of every level from the saved state; a damaged entry counts as no games. */
export function restoreRecord(raw: unknown): LevelRecord[] {
  const saved: unknown = (raw as { record?: unknown } | null)?.record;
  return Array.from({ length: MAX_LEVEL }, (_, i): LevelRecord => {
    const entry: unknown = Array.isArray(saved) ? saved[i] : null;
    const valid =
      Array.isArray(entry) &&
      entry.length === 3 &&
      entry.every((n) => Number.isSafeInteger(n) && (n as number) >= 0);
    return valid ? ([...entry] as LevelRecord) : [0, 0, 0];
  });
}

/** Such as "3 won · 1 lost"; undefined if the level was never played to the end. */
export function recordNote(record: LevelRecord): string | undefined {
  const parts = (['{n} won', '{n} drawn', '{n} lost'] as const).map((text, i) => (record[i] ? t(text, { n: record[i] }) : ''));
  return parts.filter(Boolean).join(' · ') || undefined;
}
