'use client';

import { useState } from 'react';

/** The last good read of each key while the page stays open. A failed refresh (null) and a return show it again. */
export function useLastGoodData<Data>(key: string, data: Data | null): (key: string) => Data | null {
  const [reads, setReads] = useState<ReadonlyMap<string, Data>>(new Map());
  if (data && reads.get(key) !== data) setReads(new Map(reads).set(key, data));
  return (asked) => reads.get(asked) ?? null;
}
