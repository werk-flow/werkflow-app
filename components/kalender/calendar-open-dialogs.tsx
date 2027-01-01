'use client';

import { createContext, useContext, useReducer, type ReactNode } from 'react';
import type { CalendarJob } from '@/lib/jobs/types';
import type { InteractiveCalendarSession } from '@/lib/time-tracking/types';
import type { OpenCard } from './job-event-popover';

export type CalendarAddEntry = {
  date: string;
  time?: string | undefined;
  endTime?: string | undefined;
  userId?: string | undefined;
};

/** Which popover or dialog of the calendar is open, and for what. */
type OpenDialogs = {
  helpOpen: boolean;
  selectedSession: InteractiveCalendarSession | null;
  openCard: OpenCard | null;
  addEntry: CalendarAddEntry | null;
  parkedDispatchJob: CalendarJob | null;
};

const ALL_CLOSED: OpenDialogs = {
  helpOpen: false,
  selectedSession: null,
  openCard: null,
  addEntry: null,
  parkedDispatchJob: null,
};

const OpenDialogsContext = createContext<OpenDialogs>(ALL_CLOSED);
const SetDialogsContext = createContext<((change: Partial<OpenDialogs>) => void) | null>(null);

/**
 * Holds what is open above the calendar, so opening a visit renders the dialogs
 * alone. The toolbar and the surfaces take only the setter, which never changes.
 */
export function CalendarOpenDialogs({ children }: { children: ReactNode }): React.JSX.Element {
  const [open, setDialogs] = useReducer(
    (current: OpenDialogs, change: Partial<OpenDialogs>) => ({ ...current, ...change }),
    ALL_CLOSED,
  );
  return (
    <SetDialogsContext value={setDialogs}>
      <OpenDialogsContext value={open}>{children}</OpenDialogsContext>
    </SetDialogsContext>
  );
}

/** For the dialogs alone: whoever reads this renders on every open and close. */
export function useOpenDialogs(): OpenDialogs {
  return useContext(OpenDialogsContext);
}

export function useSetDialogs(): (change: Partial<OpenDialogs>) => void {
  const setDialogs = useContext(SetDialogsContext);
  if (!setDialogs) throw new Error('useSetDialogs requires CalendarOpenDialogs.');
  return setDialogs;
}
