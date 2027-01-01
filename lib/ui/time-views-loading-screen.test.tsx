// Rule test: the time page's loading screen offers „Anträge“ to the office and to a person with open
// approvals, as far as the app knows before the page's own read, and never because the address names it.
// Without the tab the address opens the overview, as the page does. „Verlauf“ waits as the history itself
// does: a table for the office, the activities' cards for an employee. The file spawns itself: the replaced
// organization, counts and address stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { OrgRole } from '@/lib/roles';

const FIXTURE_FLAG = 'TIME_VIEWS_LOADING_SCREEN_FIXTURE';

interface Case {
  role: OrgRole;
  openApprovals: number;
  address: '' | 'tab=approvals' | 'tab=history';
  /** The person is on the way to the organization of this role; the count is still the other one's. */
  switching?: true;
  tab: boolean;
  view: 'overview' | 'approvals' | 'history';
}

const CASES: readonly Case[] = [
  { role: 'employee', openApprovals: 0, address: '', tab: false, view: 'overview' },
  { role: 'employee', openApprovals: 0, address: 'tab=approvals', tab: false, view: 'overview' },
  { role: 'employee', openApprovals: 2, address: '', tab: true, view: 'overview' },
  { role: 'employee', openApprovals: 2, address: 'tab=approvals', tab: true, view: 'approvals' },
  { role: 'buero', openApprovals: 0, address: '', tab: true, view: 'overview' },
  { role: 'buero', openApprovals: 0, address: 'tab=approvals', tab: true, view: 'approvals' },
  { role: 'admin', openApprovals: 0, address: 'tab=approvals', tab: true, view: 'approvals' },
  { role: 'employee', openApprovals: 0, address: 'tab=history', tab: false, view: 'history' },
  { role: 'buero', openApprovals: 0, address: 'tab=history', tab: true, view: 'history' },
  { role: 'admin', openApprovals: 0, address: 'tab=history', tab: true, view: 'history' },
  {
    role: 'employee',
    openApprovals: 2,
    address: 'tab=approvals',
    switching: true,
    tab: false,
    view: 'overview',
  },
];

// The server has loaded the sections, but the ref for the approved rows is still unset.
async function checkApprovalOrder() {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { BannerProvider } = await import('@/components/ui/banner');
  const { VacationApprovals } = await import('@/components/zeiterfassung/vacation-approvals');
  const { PendingApprovals } = await import('@/components/zeiterfassung/pending-approvals');
  const { TimeCorrectionRequests } = await import('@/components/zeiterfassung/time-correction-requests');
  const { SectionPlaceholder } = await import('@/components/zeiterfassung/zeiterfassung-lazy-sections');
  const { ApprovalSections } = await import('@/components/zeiterfassung/approval-sections');
  const leaveOnly = renderToStaticMarkup(
    <ApprovalSections
      organizationId="organization"
      userId="employee"
      canApproveLeave
      canApproveTime={false}
      isAdmin={false}
      currentUserRole="employee"
    />,
  );
  assert.match(leaveOnly, /Genehmigter Urlaub/);
  assert.equal(leaveOnly.match(/data-slot="list-row"/g)?.length, 6);
  mock.module('@/components/zeiterfassung/zeiterfassung-lazy-sections', () => ({
    SectionPlaceholder,
    VacationApprovals,
    PendingApprovals,
    TimeCorrectionRequests,
  }));
  const screen = renderToStaticMarkup(
    <BannerProvider>
      <ApprovalSections
        organizationId="organization"
        userId="admin"
        canApproveLeave
        canApproveTime
        isAdmin
        currentUserRole="admin"
      />
    </BannerProvider>,
  );
  assert.deepEqual(
    screen.match(
      /aria-label="(?:Urlaubsanträge|Genehmigter Urlaub)"|Zeitkorrekturen werden geladen|pending-approvals-panel/g,
    ),
    [
      'aria-label="Urlaubsanträge"',
      'Zeitkorrekturen werden geladen',
      'pending-approvals-panel',
      'aria-label="Genehmigter Urlaub"',
    ],
  );
}

async function runFixture(): Promise<void> {
  let current: Case | undefined;
  const now = (): Case => {
    assert.ok(current);
    return current;
  };
  // The organization context names its server actions; nothing here calls them.
  mock.module('server-only', () => ({}));
  const navigation = await import('next/navigation');
  mock.module('next/navigation', () => ({
    ...navigation,
    useRouter: () => ({}),
    useSearchParams: () => new URLSearchParams(now().address),
  }));
  const organization = await import('@/components/organization/organization-context');
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => {
      const activeOrg = { orgId: 'org-1', role: now().role };
      return { activeOrg, switchTarget: now().switching ? activeOrg : null };
    },
  }));
  const counts = await import('@/components/realtime/attention-count-provider');
  mock.module('@/components/realtime/attention-count-provider', () => ({
    ...counts,
    useAttentionCounts: () => ({
      actionableCount: 0,
      approvalsCount: now().openApprovals,
      unreadNotificationCount: 0,
    }),
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { ZeiterfassungContentSkeleton } = await import(
    '@/components/loading-states/zeiterfassung-content-skeleton'
  );
  const { ZeiterfassungDashboardSkeleton } = await import(
    '@/components/loading-states/zeiterfassung-dashboard-skeleton'
  );
  const { TimeCorrectionRequestsSkeleton } = await import(
    '@/components/zeiterfassung/time-correction-requests-skeleton'
  );
  const { HistoryLoading } = await import('@/components/zeiterfassung/entry-history-skeleton');
  const overview = renderToStaticMarkup(<ZeiterfassungDashboardSkeleton />);
  const approvals = renderToStaticMarkup(<TimeCorrectionRequestsSkeleton mode="approvals" />);
  const own = renderToStaticMarkup(<TimeCorrectionRequestsSkeleton mode="history" />);
  assert.match(own, />Zeitkorrekturen<\/h2>/);
  assert.match(own, />Vorschläge ändern die wirksame Zeit erst nach der Freigabe\.<\/p>/);
  assert.doesNotMatch(approvals, />Zeitkorrekturen prüfen<\/h2>|>Vorschläge ändern [^<]+<\/p>/);

  const table = renderToStaticMarkup(<HistoryLoading office />);
  const cards = renderToStaticMarkup(<HistoryLoading office={false} />);
  assert.ok(table.includes('<table') && !cards.includes('<table'));

  for (const entry of CASES) {
    current = entry;
    const screen = renderToStaticMarkup(<ZeiterfassungContentSkeleton />);
    const words = JSON.stringify(entry);
    assert.equal(screen.includes('Anträge'), entry.tab, `the tab „Anträge“: ${words}`);
    assert.equal(screen.includes(overview), entry.view === 'overview', `the overview: ${words}`);
    assert.equal(screen.includes(approvals), entry.view === 'approvals', `the review queue: ${words}`);
    assert.equal(screen.includes(own), entry.view === 'history', `the own corrections: ${words}`);
    if (entry.view === 'approvals') {
      assert.ok(screen.includes('Urlaubsanträge') && screen.includes('Genehmigter Urlaub'), words);
      assert.equal(screen.match(/data-slot="list-row"/g)?.length, 11, words);
      assert.equal(screen.split('Ablehnen').length, 10, words);
      assert.equal(screen.split('Genehmigen').length, 8, words);
      assert.equal(screen.split('Stornieren').length, 4, words);
      // time-queues.spec.ts measures the rows after the page's own code arrived. Here they end at the same width.
      assert.ok(screen.includes('max-width:calc(var(--spacing) * 294)'), `the rows' width: ${words}`);
    }
    const history = entry.view === 'history';
    assert.equal(screen.includes(table), history && entry.role !== 'employee', `the table: ${words}`);
    assert.equal(screen.includes(cards), history && entry.role === 'employee', `the cards: ${words}`);
  }
  await checkApprovalOrder();
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the time page waits with „Anträge“ for the office and for open approvals, not for the address', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
