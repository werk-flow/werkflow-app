import type { ReactNode } from 'react';

import { Card, cardProps } from '@/components/ui/card';

// What the Mitarbeiter page and its skeleton both render around the data.

/** The figures above the tabs. */
export function QuickStatsRow({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap gap-4">{children}</div>;
}

const QUICK_STAT_CLASS = 'flex-row items-center gap-2 px-3 py-2';

/** The props of a figure that links to the page behind it. */
export const quickStatLinkProps = cardProps(
  `${QUICK_STAT_CLASS} border-warning-line bg-warning-soft transition-colors hover:border-warning`,
);

export function QuickStat({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Card className={QUICK_STAT_CLASS}>
      {icon}
      {children}
    </Card>
  );
}

/** The tab strip with the refresh at its end. */
export function MembersTabsRow({ tabs, refresh }: { tabs: ReactNode; refresh: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      {tabs}
      {refresh}
    </div>
  );
}
