'use client';
import { usePathname } from 'next/navigation';
import { use, useDeferredValue } from 'react';
import { AreaNav, type AreaNavItem } from '@/components/shared/area-nav';
import type { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import type { ReactNode } from 'react';

import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

/**
 * The time area's head and scroll region around each of its pages. A page puts its action into the
 * head's slots, beside the title and on a phone as an icon, so whoever mounts one alone mounts it in here.
 */
export function TimeAreaFrame({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  // The export follows the totals when the record folds to one column.
  if (pathname.startsWith('/zeiterfassung/perioden/'))
    return <div className="h-full [&_.record-fold>div]:order-last">{children}</div>;
  const docked = pathname === '/zeiterfassung/perioden';
  return (
    <PageHeaderSlotProvider>
      <PageShell pattern="list-page">
        <PageHeader
          pattern="list-page"
          title="Zeiterfassung"
          actions={<PageHeaderSlot />}
          phoneAction={docked ? <></> : <PageHeaderSlot phone />}
          nav={nav}
        />
        <PageBody>{children}</PageBody>
        {docked && <PageHeaderSlot phone />}
      </PageShell>
    </PageHeaderSlotProvider>
  );
}

const NAV_LABEL = 'Arbeitszeitmanagement';

/** All tabs stay inside /zeiterfassung. Settings only links here, so the area keeps its header. */
const MEMBER_TABS: readonly AreaNavItem[] = [
  { href: '/zeiterfassung', label: 'Zeiterfassung', exact: true },
  { href: '/zeiterfassung/zeitkonto', label: 'Zeitkonto' },
];

type Access = Pick<
  Awaited<ReturnType<typeof getTimeAccountAccess>>,
  'canManage' | 'managementReadFailed' | 'isAdmin' | 'canProposeAdjustments'
>;

/**
 * The access read streams behind the member tabs so the header and loading view paint together
 * (lib/conventions/layout-loading-boundary.test.ts). A later read keeps the last set in the same strip.
 */
export function TimeAreaTabs({ access }: { access: Promise<Access> }) {
  const reading = useDeferredValue(access, null);
  const items = [...MEMBER_TABS];
  if (reading) {
    const { canManage, managementReadFailed, isAdmin, canProposeAdjustments } = use(reading);
    // A failed responsibility read keeps the tab: the page then shows the
    // failure with a retry and grants nothing, instead of the tab vanishing.
    if (canManage || managementReadFailed) {
      items.push({ href: '/zeiterfassung/perioden', label: 'Perioden' });
    }
    // The tab carries its page's name for every role that opens it.
    if (isAdmin || canProposeAdjustments) {
      items.push({ href: '/zeiterfassung/einstellungen', label: 'Regeln & Export' });
    }
  }
  return <AreaNav items={items} ariaLabel={NAV_LABEL} />;
}
