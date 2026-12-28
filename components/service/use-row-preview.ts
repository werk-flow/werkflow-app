'use client';

import { useRef, useState, type Ref } from 'react';
import { useKeptRow } from '@/components/shared/list-preview';
import { useMediaQuery } from '@/hooks/use-media-query';

export const NARROW_SERVICE_LIST = '(width < 96rem)';

export type RowPreview<Row> = {
  /** The row beside the list; undefined while it is closed, empty or without room. */
  current: Row | undefined;
  /** The keyboard trigger of the current row. It takes the focus back on close. */
  opener: Ref<HTMLButtonElement>;
  /** Shows a row beside the list. Undefined where a click opens the record instead. */
  preview: ((id: string) => void) | undefined;
  close: () => void;
};

/**
 * The preview a wide list page shows in its `detail`: the first row until the user picks one, and
 * the picked row by its id, so a refresh above it changes nothing. Another `scope` (the page, search
 * and filters on screen) starts again at the first row.
 */
export function useRowPreview<Row extends { id: string }>(
  rows: readonly Row[],
  scope: string,
): RowPreview<Row> {
  // `ListPageContent` shows its detail from the 2xl breakpoint; the server draws it for CSS to hide.
  const narrow = useMediaQuery(NARROW_SERVICE_LIST);
  const opener = useRef<HTMLButtonElement>(null);
  const { current, choose } = useKeptRow(rows, (row) => row.id, scope);
  const [closed, setClosed] = useState<string>();
  if (closed !== undefined && closed !== scope) setClosed(undefined);
  return {
    current: narrow || closed === scope ? undefined : current,
    opener,
    preview: narrow
      ? undefined
      : (id) => {
          setClosed(undefined);
          choose(id);
        },
    close() {
      opener.current?.focus();
      setClosed(scope);
    },
  };
}
