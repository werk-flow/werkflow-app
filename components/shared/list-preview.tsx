'use client';

import { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';

/** A preview follows stable ids, even when a refresh replaces all row objects. */
export function useListPreview<T>(rows: readonly T[], keyOf: (row: T) => string) {
  const desktop = useMediaQuery('(min-width: 80rem)');
  const [id, setId] = useState<string>();
  const timer = useRef<number | undefined>(undefined);
  function cancelHover() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancelHover, [desktop]);
  const current = rows.find((row) => keyOf(row) === id);
  if (id !== undefined && !current) setId(undefined);
  const selected = desktop ? (current ?? rows[0]) : undefined;
  return {
    desktop,
    selected,
    rowProps: (row: T) => ({
      selected: selected === row,
      onPreview: () => {
        cancelHover();
        if (desktop) setId(keyOf(row));
      },
      onHover: (link: HTMLAnchorElement) => {
        cancelHover();
        if (!desktop) return;
        timer.current = window.setTimeout(() => {
          // Filtering can remove a link without firing mouseleave.
          if (link.isConnected && link.matches(':hover')) setId(keyOf(row));
        }, 100);
      },
      onLeave: cancelHover,
    }),
  };
}
