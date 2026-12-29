'use client';

import { useState } from 'react';

/** Keeps the last good read and an open dialog on a failed refresh (null), never across two keys. */
export function useLastGoodData<Data>(key: string, data: Data | null): Data | null {
  const [last, setLast] = useState({ key, data });
  if (last.key !== key || (data && last.data !== data)) setLast({ key, data });
  return data ?? (last.key === key ? last.data : null);
}
