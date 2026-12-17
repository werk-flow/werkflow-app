import type { ReactNode } from 'react';

import { PageHeader } from '@/components/shared/page-header';
import { PageBody } from '@/components/shared/page-shell';
import { cn } from '@/lib/utils';

/** Which of the two panes leads below the `xl` breakpoint, where they cannot stand side by side. */
export type OfficeStartPane = 'calendar' | 'tasks';

export const OFFICE_START_PANES = [
  { value: 'calendar', label: 'Kalender' },
  { value: 'tasks', label: 'Aufgaben' },
] as const;
/** The height and padding of the pane switch. */
export const OFFICE_START_SWITCH_CLASS = 'h-11 p-0 sm:h-9 sm:p-0.5';

/**
 * The office's start page: the calendar the office plans with and, beside it
 * from `xl` on, what needs them now. Below `xl` the board would lose its
 * columns, so `switcher` shows one pane at a time and the calendar leads.
 * The page's one body holds both panes, and each scrolls on its own; the
 * calendar draws no body inside it (`EmbeddedCalendarContext`). The live page
 * and its skeleton share this frame, so the skeleton has the box of its content.
 */
export function OfficeStartFrame({
  pane,
  switcher,
  calendar,
  tasks,
}: {
  pane: OfficeStartPane;
  switcher: ReactNode;
  calendar: ReactNode;
  tasks: ReactNode;
}) {
  return (
    // The switcher is this page's first line, so the headers below it leave the shell's actions no room.
    <div className="flex min-h-0 flex-1 flex-col [--shell-actions:0px]">
      {/* The rendered audit opens a narrow-only switch at the phone's width (surface-audit.ts). */}
      <div data-narrow-only="" className="border-b px-4 pt-1 pb-2 sm:px-6 md:pt-2 xl:hidden">
        {switcher}
      </div>
      {/* The calendar's header carries the page title; the tasks pane, shown alone, carries its own. */}
      {pane === 'tasks' && (
        <div className="xl:hidden">
          <PageHeader title="Aufgaben" />
        </div>
      )}
      <PageBody className="flex overflow-hidden p-0 pb-0 sm:p-0 sm:pb-0">
        {/* The panes and their divider reuse classes the shared stylesheet already has:
            every class here ships in each page's start-up CSS (lab `stylesheet#decodedBytes`). */}
        <div className={cn('min-w-0 flex-1 flex-col', pane === 'tasks' ? 'hidden xl:flex' : 'flex')}>
          {calendar}
        </div>
        <div aria-hidden="true" className="hidden border-l xl:block" />
        <aside
          aria-label="Was ansteht"
          className={cn(
            'min-h-0 w-full shrink-0 overflow-x-hidden overflow-y-auto p-4 sm:p-6 xl:w-96',
            pane === 'calendar' && 'hidden xl:block',
          )}
        >
          {tasks}
        </aside>
      </PageBody>
    </div>
  );
}
