'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';

/**
 * The row a preview shows: the first one from the start, kept by id while a refresh replaces or adds rows.
 * A row that leaves hands over to the one that takes its place, the last one to the row before it. A new
 * `scope` (tab, filter, search and page in one string) starts at the first row.
 */
export function useKeptRow<T>(rows: readonly T[], keyOf: (row: T) => string, scope: string) {
  const [selection, select] = useState<{ scope: string; id: string | undefined; index: number }>({
    scope,
    id: undefined,
    index: 0,
  });
  const kept = selection.scope === scope ? selection : { id: undefined, index: 0 };
  const found = rows.findIndex((row) => keyOf(row) === kept.id);
  const index = found >= 0 ? found : Math.max(0, Math.min(kept.index, rows.length - 1));
  const current = rows[index];
  const id = current === undefined ? undefined : keyOf(current);
  if (selection.scope !== scope || selection.id !== id || selection.index !== index)
    select({ scope, id, index });
  // One identity for the hook's lifetime, so an effect may depend on it.
  const choose = useCallback((next: string) => select((last) => ({ ...last, id: next })), []);
  return { current, choose };
}

/** The preview beside a list, chosen by focus, click or hover; `useKeptRow` says which row it keeps. */
export function useListPreview<T>(rows: readonly T[], keyOf: (row: T) => string, scope: string) {
  const desktop = useMediaQuery('(min-width: 80rem)');
  const { current, choose } = useKeptRow(rows, keyOf, scope);
  const timer = useRef<number | undefined>(undefined);
  function cancelHover() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancelHover, [desktop]);
  const selected = desktop ? current : undefined;
  return {
    desktop,
    selected,
    rowProps: (row: T) => ({
      selected: selected === row,
      onPreview: () => {
        cancelHover();
        if (desktop) choose(keyOf(row));
      },
      onHover: (element: HTMLElement) => {
        cancelHover();
        if (!desktop) return;
        timer.current = window.setTimeout(() => {
          // Filtering can remove a row without firing mouseleave.
          if (element.isConnected && element.matches(':hover')) choose(keyOf(row));
        }, 100);
      },
      onLeave: cancelHover,
    }),
  };
}
