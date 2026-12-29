'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type FieldTab = 'work' | 'details' | 'order';
export const FieldPanel = createContext<FieldTab | null>(null);
export const FieldNoticeSlot = createContext<HTMLElement | null>(null);
export const FieldHistorySlot = createContext<HTMLElement | null | undefined>(undefined);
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
