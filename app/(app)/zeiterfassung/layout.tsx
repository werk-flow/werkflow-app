import type { ReactNode } from 'react';
import { TimeAreaFrame, TimeAreaTabs } from '@/components/zeiterfassung/time-area-frame';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';

export default function ZeiterfassungLayout({ children }: { children: ReactNode }) {
  return <TimeAreaFrame nav={<TimeAreaTabs access={getTimeAccountAccess()} />}>{children}</TimeAreaFrame>;
}
