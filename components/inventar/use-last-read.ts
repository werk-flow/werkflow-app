import { useState } from 'react';

/**
 * What a page shows after each of its reads: this read, or after a failed one the last read
 * of the same key, so an open dialog keeps its entries. Null when that key never loaded.
 */
export function useLastRead<Read extends object>(
  /** The caller and the query of the read: another one never shows this one's records. */
  readKey: string,
  /** Null when the read failed; the same object until the next read. */
  read: Read | null,
): Read | null {
  const [last, setLast] = useState({ readKey, read });
  if (last.readKey !== readKey || (read && last.read !== read)) setLast({ readKey, read });
  return read ?? (last.readKey === readKey ? last.read : null);
}
