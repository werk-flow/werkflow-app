'use client';

import { useState, type ReactNode } from 'react';

import { ListPanes } from '@/components/shared/list-panes';
import { OFFICE_START_SIDE_LABEL, OfficeStartTabs, type OfficeStartPane } from './office-start-tabs';

export type OfficeStartLayoutProps = {
  figures?: ReactNode;
  calendar: ReactNode;
  tasks: ReactNode;
};

/**
 * The office's start page with its pane switch: below `xl` the calendar leads and „Aufgaben“ is one tap away; from
 * `xl` on both stand side by side and the switch is hidden. The pane is session state, like a scroll position.
 */
export function OfficeStartLayout({ figures, calendar, tasks }: OfficeStartLayoutProps) {
  const [pane, setPane] = useState<OfficeStartPane>('result');
  return (
    <ListPanes
      figures={figures}
      shown={pane}
      result={calendar}
      side={tasks}
      sideLabel={OFFICE_START_SIDE_LABEL}
      tabs={<OfficeStartTabs value={pane} onChange={setPane} />}
    />
  );
}
