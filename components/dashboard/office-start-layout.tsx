'use client';

import { useState, type ReactNode } from 'react';

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { OfficeStartFrame, type OfficeStartPane } from './office-start-frame';

function isPane(value: string): value is OfficeStartPane {
  return value === 'calendar' || value === 'tasks';
}

/**
 * The office's start page with its pane switch: below `xl` the calendar
 * leads and „Aufgaben“ is one tap away; from `xl` on both stand side by side
 * and the switch is hidden. The pane is session state, like a scroll position.
 */
export type OfficeStartLayoutProps = {
  calendar: ReactNode;
  tasks: ReactNode;
  /** The open tasks the start page lists, once read. */
  taskCount: number | null;
};

export function OfficeStartLayout({ calendar, tasks, taskCount }: OfficeStartLayoutProps) {
  const [pane, setPane] = useState<OfficeStartPane>('calendar');
  return (
    <OfficeStartFrame
      pane={pane}
      calendar={calendar}
      tasks={tasks}
      switcher={
        <Tabs
          panels={false}
          value={pane}
          onValueChange={(value) => {
            if (isPane(value)) setPane(value);
          }}
        >
          <TabsList aria-label="Startseite" className="h-11 p-0 sm:h-9 sm:p-0.5">
            <TabsTrigger className="h-11 sm:h-8" value="calendar">
              Kalender
            </TabsTrigger>
            <TabsTrigger className="h-11 sm:h-8" value="tasks">
              Aufgaben
              {taskCount !== null && <span className="tabular-nums">({taskCount})</span>}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      }
    />
  );
}
