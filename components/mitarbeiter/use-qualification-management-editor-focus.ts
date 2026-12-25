'use client';

import { useEffect, useRef, useState } from 'react';
import type { OptimisticListItem } from '@/hooks/use-optimistic-list';
import type { EmployeeCapabilityRecord } from '@/lib/qualifications/types';

export type EditorAction = 'edit' | 'renew';

/** Names an entry's button, so the focus finds it again after the list was read anew. */
export function editorFocusKey(recordId: string, action: EditorAction): string {
  return `qualification-${action}:${recordId}`;
}

type Opener = { recordId: string; action: EditorAction };

type EditorFocusInput = {
  records: readonly OptimisticListItem<EmployeeCapabilityRecord>[];
  /** The form holds an entry to change or renew. */
  editing: boolean;
  anyBusy: boolean;
};

/**
 * One form edits every entry and can stand far above the entry's row. Opening it brings the form into
 * view with the focus in its first field that is not locked. Closing it returns the focus to the row:
 * to the pressed button after „Abbrechen“, to the saved entry once the refreshed list confirms it.
 */
export function useQualificationManagementEditorFocus({ records, editing, anyBusy }: EditorFocusInput) {
  const opener = useRef<Opener | null>(null);
  const [opened, setOpened] = useState<Opener | null>(null);

  // After the render that fills the form: the date field takes the date it edits when it gets the focus,
  // so an earlier focus would let a key change the date that stood there before.
  useEffect(() => {
    if (!opened) return;
    opener.current = opened;
    const field = document.getElementById('qualification-valid-from');
    field?.focus({ preventScroll: true });
    field?.closest('form')?.scrollIntoView({ block: 'start' });
  }, [opened]);

  useEffect(() => {
    const closed = opener.current;
    if (!closed || editing || anyBusy) return;
    const renewed = records.find(({ item }) => item.supersedesId === closed.recordId);
    const row = renewed ?? records.find(({ item }) => item.id === closed.recordId);
    if (row?.isOptimistic) return;
    opener.current = null;
    // Focus on another control is the person's own move.
    if (!row || (document.activeElement && document.activeElement !== document.body)) return;
    const key = editorFocusKey(row.item.id, renewed ? 'edit' : closed.action);
    const button = document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`);
    button?.focus();
  }, [records, editing, anyBusy]);

  return (recordId: string, action: EditorAction) => setOpened({ recordId, action });
}
