import type { Json } from '@werkflow/database-types';

/** The values an edit opened with under their column names, as the update functions take them in `_expected`. */
export function openedColumns(expected: Readonly<Record<string, Json | undefined>>): Json {
  return Object.fromEntries(
    Object.entries(expected).map(([key, value]) => [
      key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      value,
    ]),
  );
}
