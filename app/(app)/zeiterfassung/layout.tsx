import { Suspense, type ReactNode } from 'react';

import { AreaNav, type AreaNavItem } from '@/components/shared/area-nav';
import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';

const NAV_LABEL = 'Arbeitszeitmanagement';

/** The tabs every member sees; the access read adds the others. */
const MEMBER_TABS: readonly AreaNavItem[] = [
  { href: '/zeiterfassung', label: 'Zeiterfassung', exact: true },
  { href: '/zeiterfassung/zeitkonto', label: 'Zeitkonto' },
];

async function ZeiterfassungTabs() {
  const { canManage, managementReadFailed, isAdmin, canProposeAdjustments } = await getTimeAccountAccess();
  const items = [...MEMBER_TABS];
  // A failed responsibility read keeps the tab: the page then shows the
  // failure with a retry and grants nothing, instead of the tab vanishing.
  if (canManage || managementReadFailed) {
    items.push({ href: '/zeiterfassung/perioden', label: 'Perioden' });
  }
  // The tab carries its page's name for every role that opens it.
  if (isAdmin || canProposeAdjustments) {
    items.push({ href: '/zeiterfassung/einstellungen', label: 'Regeln & Export' });
  }
  return <AreaNav items={items} ariaLabel={NAV_LABEL} />;
}

// The area header and its route tabs live here so they survive subpage
// navigation and loading states. Every tab stays inside /zeiterfassung: the
// time rules are a real subpage and the settings area only links to them
// (owner ruling 2, 2026-09-03). A subpage portals its primary action into the
// header's slots, so „Manuelle Eintragung“ sits beside the title on the
// overview only (owner decision 2026-10-03), on a phone as a plus. The access read streams behind
// the member tabs, so the header and the subpage's loading state paint at
// once (lib/conventions/layout-loading-boundary.test.ts).
export default function ZeiterfassungLayout({ children }: { children: ReactNode }) {
  return (
    <PageHeaderSlotProvider>
      <PageShell pattern="list-page">
        <PageHeader
          pattern="list-page"
          title="Zeiterfassung"
          actions={<PageHeaderSlot />}
          phoneAction={<PageHeaderSlot phone />}
          nav={
            <Suspense fallback={<AreaNav items={MEMBER_TABS} ariaLabel={NAV_LABEL} />}>
              <ZeiterfassungTabs />
            </Suspense>
          }
        />
        <PageBody>{children}</PageBody>
      </PageShell>
    </PageHeaderSlotProvider>
  );
}
