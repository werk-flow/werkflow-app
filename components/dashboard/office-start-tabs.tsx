import type { ReactElement } from 'react';

import { PageTabs } from '@/components/ui/page-tabs';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';

export const OFFICE_START_SIDE_LABEL = 'Was ansteht';

export type OfficeStartPane = 'result' | 'side';
const PANES: { value: OfficeStartPane; label: string }[] = [
  { value: 'result', label: 'Kalender' },
  { value: 'side', label: 'Aufgaben' },
];

type Switch =
  | { loading: true }
  | { loading?: false; value: OfficeStartPane; onChange: (value: OfficeStartPane) => void };

/** The start page's pane switch and its placeholder. Below `xl` one pane shows at a time. */
export function OfficeStartTabs(props: Switch): ReactElement {
  if (props.loading) return <TabStripSkeleton items={PANES} />;
  return <PageTabs label="Startseite" items={PANES} value={props.value} onChange={props.onChange} />;
}
