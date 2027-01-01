import type { ReactNode } from 'react';
import { ScrollRegion } from '@/components/ui/scroll-region';

/** The live calendar's own region, so a week wider than the column stays inside it. */
export function CalendarPaneSkeleton({ children }: { children: ReactNode }) {
  return (
    <ScrollRegion name="calendar" className="flex-1 overflow-hidden">
      {children}
    </ScrollRegion>
  );
}
