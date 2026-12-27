'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import type { FieldTab } from './field-record-page';

export const FieldPanel = createContext<FieldTab | null>(null);
export const FieldNoticeSlot = createContext<HTMLElement | null>(null);
export const FieldStale = createContext(false);
export const FieldActionSlot = createContext<HTMLElement | null | undefined>(undefined);

export function useFieldTab() {
  return useContext(FieldPanel);
}

/** Undefined keeps the original inline action. A missing or stale field slot offers no action. */
export function FieldNext({ children, active = true }: { children: ReactNode; active?: boolean }) {
  const host = useContext(FieldActionSlot);
  const stale = useContext(FieldStale);
  if (!active || host === undefined) return children;
  return !stale && host && createPortal(children, host);
}

const WIDE = '(min-width: 72rem)';

/** Only the visible location owns a target. The same rule places the loading bars. */
export function FieldPosition({ desktop, children }: { desktop: boolean; children: ReactNode }) {
  return useMediaQuery(WIDE) === desktop ? children : null;
}

export function FieldFacts({ children, contact }: { children: ReactNode; contact: ReactNode }) {
  const desktop = useMediaQuery(WIDE);
  return (
    <div
      data-pattern-region={desktop ? 'facts' : undefined}
      className={cn('col-start-[-2] row-start-1 min-w-0 space-y-3 text-action', desktop && 'border-l pl-6')}
    >
      {children}
      {desktop && contact}
    </div>
  );
}
