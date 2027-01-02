'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { PlainButton } from '@/components/ui/plain-button';
import { useMediaQuery } from '@/hooks/use-media-query';

/**
 * The row a preview shows: the first one from the start, kept by id while a refresh replaces or adds rows.
 * A row that leaves hands over to the one that takes its place, the last one to the row before it. A new
 * `scope` (tab, filter, search and page in one string) starts at the first row. `rows` is null after a
 * failed read, which says nothing about the row: the next successful read finds it again.
 */
function useKeptRow<T>(rows: readonly T[] | null, keyOf: (row: T) => string, scope: string) {
  const [selection, select] = useState<{ scope: string; id: string | undefined; index: number }>({
    scope,
    id: undefined,
    index: 0,
  });
  const kept = selection.scope === scope ? selection : { id: undefined, index: 0 };
  const found = rows?.findIndex((row) => keyOf(row) === kept.id) ?? -1;
  const index = found >= 0 ? found : Math.max(0, Math.min(kept.index, (rows?.length ?? 0) - 1));
  const current = rows?.[index];
  const id = current === undefined ? undefined : keyOf(current);
  if (rows && (selection.scope !== scope || selection.id !== id || selection.index !== index))
    select({ scope, id, index });
  // One identity for the hook's lifetime, so an effect may depend on it.
  const choose = useCallback((next: string) => select((last) => ({ ...last, id: next })), []);
  return { current, choose };
}

const NARROW_LIST = '(width < 96rem)';

/** Whether a row can open beside its list, for the rows and their placeholders. */
export function useRowPreviewFits(): boolean {
  // The server cannot know the width: it draws the preview, and CSS hides it until the page hydrates.
  return !useMediaQuery(NARROW_LIST);
}

/**
 * The row open beside a list that `ListContentFrame` draws, with a button to close it. Below its 2xl width
 * no row is open, and `preview` is missing: a row then opens its page. A window made narrow and wide again
 * shows what it showed before. `rows` is null after a failed read, and `scope` as for `useKeptRow`.
 */
export function useRowPreview<T, Opener extends HTMLElement = HTMLButtonElement>(
  rows: readonly T[] | null,
  keyOf: (row: T) => string,
  scope: string,
) {
  const narrow = !useRowPreviewFits();
  const opener = useRef<Opener>(null);
  const { current, choose } = useKeptRow(rows, keyOf, scope);
  // A closed preview stays closed until the scope changes or a row is chosen.
  const [closed, setClosed] = useState<string>();
  if (closed !== undefined && closed !== scope) setClosed(undefined);
  // One identity, so rows wrapped in `memo` do not draw again with their list.
  const show = useCallback(
    (id: string) => {
      // During hydration CSS can hide the pane before the media query subscribes.
      if (window.matchMedia(NARROW_LIST).matches) return false;
      setClosed(undefined);
      choose(id);
      return true;
    },
    [choose],
  );
  return {
    current: narrow || closed === scope ? undefined : current,
    opener,
    preview: narrow ? undefined : show,
    close() {
      opener.current?.focus();
      setClosed(scope);
    },
  };
}

/** What the rows of a list need of its preview. */
export type RowPreview<T> = Pick<ReturnType<typeof useRowPreview<T>>, 'current' | 'opener' | 'preview'>;

/** The control in a table row that opens the preview by keyboard; plain words where no preview fits. */
export function PreviewOpener<Entry extends { id: string }>({
  entry,
  preview: { current, opener, preview: show },
  label,
  className,
  children,
}: {
  entry: Entry;
  preview: RowPreview<Entry>;
  /** Names the record, after „Vorschau:“. It holds the words the button shows. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  if (!show) return <span className={className}>{children}</span>;
  const shown = current?.id === entry.id;
  return (
    <PlainButton
      ref={shown ? opener : null}
      aria-label={`Vorschau: ${label}`}
      aria-pressed={shown}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        show(entry.id);
      }}
    >
      {children}
    </PlainButton>
  );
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
