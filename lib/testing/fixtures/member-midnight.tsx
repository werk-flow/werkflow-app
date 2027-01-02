import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { act, createRef, useImperativeHandle, type ReactNode } from 'react';
import { ORGANIZATION_A as organizationId } from './action-boundary-world';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { memberLiveDay } from '@/lib/time-tracking/member-day';
import type { QualificationWorkspace } from '@/lib/qualifications/types';
import { computeWeekLabel, getWeekBounds } from '@/lib/time-tracking/weekly';

const nav = { ...(await import('next/navigation')) };
const { adminId, as, clock, goTo, jobId, rowsOf, workerId } = await import('./running-time-correction-world');
const scenario = process.argv[2];
const onBreak = scenario === 'break';
const sunday = (time: string) => `2026-11-08T${time}:00+01:00`;
const [schedule] = rowsOf('work_schedules');
assert.ok(schedule);
schedule.monday_minutes = 390;
await clock(sunday('22:00'), 'start', scenario === 'job' ? 'work on the job' : 'work');
if (onBreak) await clock(sunday('23:00'), 'switch', 'break');
goTo(sunday('23:58'));
as('admin');

const { getTimeEntries, getTimeEntriesForJob } = await import('@/lib/time-tracking/entry-read-actions');
const { getTodayTargetsForMembers, getWeeklyTargets } = await import('@/lib/personnel/target-actions');
const breakPolicy = getDefaultTimeTrackingSettings(organizationId);
const week = await getWeeklyTargets({ userId: workerId });
assert.ok(week.success);
const weekLabel = computeWeekLabel(getWeekBounds().monday);
const initialWeek = { weekData: [], weekLabel, todayIndex: 6, weekTargets: week.targets };
const reads: string[] = [];
mock.module('@/lib/data/background-read-client', () => ({
  readInBackground: async (kind: string, input: Parameters<typeof getTimeEntries>[0]) => {
    reads.push(kind);
    if (kind === 'time-entries-for-job') return getTimeEntriesForJob(jobId);
    if (kind === 'attention-overview') return { success: true, overview: { tasks: [] } };
    if (kind === 'break-policy') return { success: true, breakPolicy };
    if (kind === 'weekly-targets') return getWeeklyTargets({ userId: workerId });
    return getTimeEntries(input);
  },
}));

let route = getTodayTargetsForMembers();
function refresh() {
  reads.push('route');
  if (scenario === 'work' || onBreak) route = getTodayTargetsForMembers();
}
mock.module('next/navigation', () => ({ ...nav, useRouter: () => ({ refresh }) }));
mock.module('@/hooks/use-realtime-router-refresh', () => ({ useRealtimeRouterRefresh: () => refresh }));
const nothing = () => null;
const useBanner = () => ({ showBanner: mock() });
mock.module('@/components/ui/banner', () => ({
  BannerProvider: nothing,
  useBanner,
  useOptionalBanner: nothing,
  UrlFlashBanner: nothing,
}));
let teamsOpen = false;
const attention = { ...(await import('@/components/realtime/attention-count-provider')) };
mock.module('@/components/realtime/attention-count-provider', () => ({
  ...attention,
  useAttentionCounts: () => ({ approvalsCount: 0 }),
}));
mock.module('@/components/shared/list-page', () => ({
  ListPage: ({ children }: { children: ReactNode }) => children,
}));
const frame = { ...(await import('@/components/mitarbeiter/directory-frame')) };
mock.module('@/components/mitarbeiter/directory-frame', () => ({
  ...frame,
  DirectoryContent: ({ results }: { results: { content: ReactNode } }) => results.content,
}));
mock.module('@/components/mitarbeiter/directory-filters', () => ({
  useDirectoryFilters: () => ({
    tab: teamsOpen ? 'teams' : 'members',
    query: {},
    matches: () => true,
    miss: null,
    search: {},
    tools: {},
  }),
}));
mock.module('@/components/mitarbeiter/personnel-preview', () => ({
  usePersonnelPreview: () => ({}),
  PreviewTrigger: nothing,
}));
mock.module('@/components/mitarbeiter/invite-dialog', () => ({ InviteDialog: nothing }));
mock.module('@/components/mitarbeiter/use-create-personnel-dialog-form', () => ({
  useCreatePersonnelDialogForm: () => ({}),
}));
mock.module('@/components/mitarbeiter/create-personnel-dialog', () => ({ CreatePersonnelDialog: nothing }));
// Refuse the edit to keep its success refresh out of the rollover reads.
const actions = await import('@/lib/qualifications/actions');
const end = spyOn(actions, 'endTeamMembership').mockResolvedValue({ success: false, error: 'load_failed' });
const { useTeamManagement } = await import('@/components/mitarbeiter/use-team-management');
const member = {
  id: 'ongoing',
  organizationId,
  teamId: 'team',
  employeeRecordId: workerId,
  validFrom: '2026-11-08',
  validUntil: null,
  createdAt: '',
  updatedAt: '',
};
const expired = { ...member, id: 'expired', employeeRecordId: adminId, validUntil: member.validFrom };
const workspace: QualificationWorkspace = {
  isAdmin: true,
  teams: [],
  teamMemberships: [member, expired],
  employees: [],
  capabilities: [],
  employeeCapabilities: [],
  apprenticeWarningEnabled: false,
};
const team = createRef<ReturnType<typeof useTeamManagement>>();
function TeamManagementSection(input: Parameters<typeof useTeamManagement>[0]) {
  const live = useTeamManagement(input);
  useImperativeHandle(team, () => live);
  return null;
}
mock.module('@/components/mitarbeiter/team-management-section', () => ({ TeamManagementSection }));
const membersTable = { ...(await import('@/components/mitarbeiter/members-table')) };
const memberRow = mock(membersTable.memberRow);
mock.module('@/components/mitarbeiter/members-table', () => ({ memberRow, MembersTable: nothing }));
const { MitarbeiterTabs } = await import('@/components/mitarbeiter/mitarbeiter-tabs');
const detailTime = await import('@/components/mitarbeiter/use-mitarbeiter-detail-live-time');
// Render the live hooks into an empty root. Drive the browser's minute callbacks by hand.
const { createRoot } = await import('react-dom/client');
const ticks = new Set<() => void>();
const ownerDocument = new EventTarget();
const body = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: Object.assign(new EventTarget(), {
    document: { body },
    HTMLIFrameElement: class {},
    setTimeout: (tick: () => void) => {
      ticks.add(tick);
      return tick;
    },
    clearTimeout: (tick: () => void) => ticks.delete(tick),
    setInterval: (tick: () => void) => tick,
    clearInterval: () => {},
  }),
});
const root = createRoot(window.document.body);
const time = createRef<ReturnType<typeof detailTime.useMitarbeiterDetailLiveTime>>();
const detailInput = { organizationId, userId: workerId, breakPolicy, initialWeek };
function Detail() {
  const live = detailTime.useMitarbeiterDetailLiveTime(detailInput);
  useImperativeHandle(time, () => live);
  return null;
}
const profile = { first_name: '', last_name: '', email: '', joined_at: sunday('00:00') };
async function renderRoute() {
  const targets = await route;
  assert.ok(targets.success);
  root.render(
    <>
      <Detail />
      <MitarbeiterTabs
        membersFailed={false}
        invitesFailed={false}
        failedRegions={[]}
        members={[{ ...profile, user_id: workerId, role: 'employee' }]}
        invites={[]}
        joinRequests={[]}
        personnelEntries={[]}
        personnelProfileNames={{}}
        targetsByUserId={targets.targetsByUserId}
        removalBlockedByUserId={{}}
        nextHolderAccessChangeAt={null}
        currentUserId={adminId}
        currentUserRole="admin"
        organizationId={organizationId}
        breakPolicy={breakPolicy}
        qualificationWorkspace={workspace}
      />
    </>,
  );
}

async function tick(time: string) {
  goTo(time);
  await act(async () => {
    const previous = route;
    for (const fire of ticks) fire();
    // The browser runs 30 seconds ahead of the server in the break case.
    if (onBreak) goTo(new Date(Date.parse(time) - 30_000).toISOString());
    if (route !== previous) await renderRoute();
  });
  goTo(time);
}

function checkDay(minutes: number, target: number) {
  const detail = time.current;
  assert.ok(detail);
  const options = memberRow.mock.lastCall?.[1];
  const row = options?.statusMap?.[workerId];
  const goal = options?.targetsByUserId?.[workerId];
  assert.equal(detail.status?.status, onBreak ? 'on_break' : 'working');
  assert.equal(row?.status, detail.status?.status);
  assert.equal(detail.todayTarget?.date, getBusinessTodayIso());
  assert.equal(goal?.date, getBusinessTodayIso());
  const { breakMinutes, workMinutes, overtimeMinutes } = detail.memberBreakdown;
  assert.equal(onBreak ? breakMinutes : workMinutes + overtimeMinutes, minutes);
  assert.equal(detail.todayTargetMinutes, target);
  assert.equal(goal?.targetMinutes, target);
  assert.deepEqual(memberLiveDay(row, target, detail.now.getTime()).breakdown, detail.memberBreakdown);
}

async function checkReads(initial: string[], overnight: string[]) {
  assert.deepEqual(reads.sort(), initial);
  await tick(sunday('23:59'));
  assert.deepEqual(reads.sort(), initial);
  await tick('2026-11-09T00:00:00+01:00');
  assert.deepEqual(reads.sort(), initial);
  await tick('2026-11-09T00:01:00+01:00');
  const expected = [...initial, ...overnight].sort();
  assert.deepEqual(reads.sort(), expected);
  await tick('2026-11-09T00:02:00+01:00');
  assert.deepEqual(reads.sort(), expected);
}

async function checkAttention() {
  mock.module('@/components/organization/organization-context', () => ({
    useOrganization: () => ({ activeOrgId: organizationId }),
  }));
  const section = { ...(await import('@/components/shared/section')) };
  mock.module('@/components/shared/section', () => ({ ...section, RegionContent: nothing }));
  const counts = { actionableCount: 0, approvalsCount: 0, unreadNotificationCount: 0 };
  const readCounts = async (url: Parameters<typeof fetch>[0]) => {
    reads.push(String(url));
    return Response.json({ success: true, counts });
  };
  globalThis.fetch = Object.assign(readCounts, { preconnect: fetch.preconnect });
  const { AttentionCountProvider } = await import('@/components/realtime/attention-count-provider');
  const { useLiveAttentionOverview } = await import('@/components/aufgaben/use-aufgaben-overview');
  const { OwnQualificationOverview } = await import('@/components/mitarbeiter/own-qualification-overview');
  function Tasks() {
    useLiveAttentionOverview();
    return null;
  }
  await act(() =>
    root.render(
      <AttentionCountProvider initialCounts={counts} initialOrganizationId={organizationId}>
        <Tasks />
        <OwnQualificationOverview profile={null} />
      </AttentionCountProvider>,
    ),
  );
  await checkReads(['attention-overview'], ['attention-overview', '/api/attention-counts', 'route']);
}

async function checkJob() {
  // Of the page only its recorded time.
  mock.module('@/components/auftraege/job-detail/job-record', () => ({
    JobRecord: ({ parts }: { parts: { time: ReactNode } }) => parts.time,
  }));
  mock.module('@/components/auftraege/job-detail/job-detail-time-card', () => ({
    JobDetailTimeCard: nothing,
  }));
  mock.module('@/components/auftraege/job-detail/job-detail-overview', () => ({
    JobDetailOverview: ({ record }: { record: () => ReactNode }) => record(),
  }));
  mock.module('@/components/auftraege/job-detail/held-until-hydrated', () => ({
    HeldUntilHydrated: ({ children }: { children: ReactNode }) => children,
  }));
  const { job } = await import('../../../tests/ui-contracts/example-job');
  const summary = spyOn(
    await import('@/components/auftraege/job-detail/use-job-detail-time-summary'),
    'useJobDetailTimeSummary',
  );
  const { JobDetailContent } = await import('@/components/auftraege/job-detail/job-detail-content');
  await act(() =>
    root.render(
      <JobDetailContent
        job={{ ...job, id: jobId, organizationId }}
        members={[]}
        currentUserId={adminId}
        pageStale={false}
        instructionItems={[]}
        initialArtifacts={[]}
        documents={[]}
        materialLines={[]}
        inventoryItems={[]}
        inventoryLocations={[]}
        lifecycleSnapshot={null}
        handoverWorkspace={null}
        requestEntries={[]}
      />,
    ),
  );
  await checkReads(['time-entries-for-job'], ['time-entries-for-job']);
  const result = summary.mock.results.at(-1);
  assert.ok(result?.type === 'return');
  const worker = result.value?.activeWorkers[0];
  assert.equal(worker?.userId, workerId);
  assert.equal(worker?.liveMinutes, 2);
}

async function checkTeam() {
  const add = spyOn(actions, 'addTeamMembership').mockResolvedValue({ success: true });
  const target = { ...member, id: member.teamId, name: 'Team', description: null, dissolvedAt: null };
  await act(() => root.render(<TeamManagementSection {...workspace} />));
  await act(() => {
    team.current?.setMembershipWindowByTeam({
      team: { validFrom: '2026-11-07', validUntil: member.validFrom },
      other: { validFrom: member.validFrom, validUntil: '' },
    });
    team.current?.setSelectedEmployeeByTeam({ team: workerId });
  });
  await act(() => team.current?.handleAddMembership(target, mock()));
  assert.deepEqual(reads, ['route']);
  await tick('2026-11-09T00:00:00+01:00');
  assert.deepEqual(reads, ['route']);
  await act(() => team.current?.setSelectedEmployeeByTeam({ team: adminId, other: workerId }));
  await act(() => team.current?.handleAddMembership(target, mock()));
  await act(() => team.current?.handleAddMembership({ ...target, id: 'other' }, mock()));
  assert.deepEqual(
    add.mock.calls.map(([input]) => input.validFrom),
    ['2026-11-07', '2026-11-09', member.validFrom],
  );
}

async function checkMembers() {
  await act(renderRoute);
  await tick(sunday('23:59'));
  checkDay(onBreak ? 59 : 119, 0);
  assert.deepEqual(reads, ['time-entries', 'time-entries']);
  // The Teams tab used to request its own route refresh. Open it across midnight in the break case.
  teamsOpen = onBreak;
  if (onBreak) await act(renderRoute);
  await tick('2026-11-09T00:00:00+01:00');
  if (onBreak) {
    goTo('2026-11-09T00:00:30+01:00');
    const controller = team.current;
    assert.ok(controller);
    const active = controller.activeMembershipsByTeam.get(member.teamId)?.map(({ item }) => item.id);
    await act(() => controller.handleEndMembership(member));
    assert.equal(end.mock.lastCall?.[0].validUntil, '2026-11-09');
    assert.deepEqual(active, [member.id]);
  }
  assert.deepEqual(reads, ['time-entries', 'time-entries']);
  await tick('2026-11-09T00:01:00+01:00');
  teamsOpen = false;
  if (onBreak) await act(renderRoute);
  checkDay(1, 390);
  await tick('2026-11-09T00:02:00+01:00');
  checkDay(2, 390);
  const entries = Array<string>(5).fill('time-entries');
  assert.deepEqual(reads.sort(), ['break-policy', 'route', ...entries, 'weekly-targets']);
}

if (scenario === 'job') await checkJob();
else if (scenario === 'team') await checkTeam();
else if (scenario === 'attention') await checkAttention();
else await checkMembers();
await act(async () => root.unmount());
