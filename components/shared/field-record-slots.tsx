'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FieldTab } from './field-record-frame';

export const FieldPanel = createContext<FieldTab | null>(null);
export const FieldNoticeSlot = createContext<HTMLElement | null>(null);
export const FieldActionSlot = createContext<HTMLElement | null | undefined>(undefined);

export function useFieldTab() {
  return useContext(FieldPanel);
}

/** Undefined keeps the original inline action. A missing or stale field slot offers no action. */
export function FieldNext({ children, active = true }: { children: ReactNode; active?: boolean }) {
  const host = useContext(FieldActionSlot);
  if (!active || host === undefined) return children;
  return host && createPortal(children, host);
}
