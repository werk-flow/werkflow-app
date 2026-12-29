import { expect, spyOn, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import StandaloneJobLoading from '@/app/(app)/auftraege/[jobNumber]/loading';
import NestedJobLoading from '@/app/(app)/auftraege/projekt/[projectNumber]/[jobNumber]/loading';
import { JobRecordLoading } from '@/components/auftraege/job-detail/job-record-loading';
import { ProjectDetailChildJobsCard } from '@/components/auftraege/project-detail/project-detail-child-jobs-card';
import * as sources from '@/components/auftraege/work-pack/field-work-pack-data';
import { FieldWorkPackPage } from '@/components/auftraege/work-pack/field-work-pack-page';
import * as clock from '@/components/auftraege/work-pack/field-work-pack-time-section';
import { DetailColumns } from '@/components/shared/detail-columns';
import { fieldRecordLoading } from '@/components/shared/field-record-loading';
import * as organization from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import * as jobs from '@/lib/jobs/actions';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import * as orders from '@/lib/orders/reads';
import type { OrgRole } from '@/lib/roles';
import { inertRouter } from '@/lib/testing/inert-router';
import { NO_RECORDED_VISIT } from '@/lib/work-artifacts/types';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

function renderJob(role: OrgRole | null, page: ReactElement) {
  const orgId = job.organizationId;
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <BannerProvider>
          <organization.OrganizationProvider
            initialMemberships={
              role ? [{ orgId, role, name: 'Werkstatt', uniqueCode: 'test', joinedAt: job.createdAt }] : []
            }
            initialActiveOrgId={role ? orgId : null}
            initialActiveOrgCookieNeedsSync={false}
          >
            {page}
          </organization.OrganizationProvider>
        </BannerProvider>
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );
}

for (const [route, Loading, nested] of [
  ['standalone', StandaloneJobLoading, false],
  ['project', NestedJobLoading, true],
] as const) {
  for (const role of ['employee', 'admin', 'buero', null] as const) {
    test(`the ${route} job selects one loading view for ${role ?? 'no active organization'}`, () => {
      const switcher = spyOn(organization, 'RoleLoading');
      try {
        const html = renderJob(role, <Loading />);
        expect(switcher).toHaveBeenCalledTimes(1);
        if (role === 'employee') {
          expect(html).toContain('data-pattern="record-page"');
          const field = fieldRecordLoading((tracks) => (
            <DetailColumns layout="field">{tracks}</DetailColumns>
          ));
          expect(html).toBe(renderJob(role, field));
          expect(html).toContain('data-pattern-region="quick"');
          expect(html).toContain('data-pattern-region="next"');
          expect(html).not.toContain('record-standard');
        } else {
          expect(html).toBe(renderJob(role, <JobRecordLoading nested={nested} />));
        }
      } finally {
        switcher.mockRestore();
      }
    });
  }
}

test('the field loader keeps the visit and the action in their phone and desktop tracks', () => {
  const html = renderJob('employee', <StandaloneJobLoading />);
  expect(html).toBe(renderJob('employee', <NestedJobLoading />));

  function expectOne(selector: string) {
    let count = 0;
    new HTMLRewriter()
      .on(selector, {
        element() {
          count += 1;
        },
      })
      .transform(html);
    expect(count, selector).toBe(1);
  }

  // The field frame shows the contact and header action at 72rem, before the grid fits two tracks.
  const phone = '[class~="min-[72rem]:hidden"]';
  const desktop = '[class~="min-[72rem]:block"]';
  // Two 28px bars and their 4px gap reserve the two 30px lines of a typical phone title.
  expectOne('[data-slot="skeleton"][class~="h-7"][class~="md:h-8"]');
  expectOne('[data-slot="skeleton"][class~="mt-1"][class~="h-7"][class~="sm:hidden"]');
  expectOne(`${phone} [data-pattern-region="quick"]`);
  expectOne(`[data-pattern-region="facts"]${desktop} [data-pattern-region="quick"]`);
  expectOne(`[data-pattern-region="header"] [data-pattern-region="next"]${desktop}`);
  expectOne(`[data-pattern-region="next"]${phone} [data-slot="skeleton"][class~="md:h-9"]`);
  expectOne('[data-pattern-region="side"][class~="@7xl/detail:block"]');
});

const project = { id: 'parent', name: 'Heizzentrale', projectNumber: 'PR/007' };
const assignment = {
  id: 'assignment',
  jobId: job.id,
  userId: job.createdBy,
  assignedBy: job.createdBy,
  assignedAt: job.createdAt,
  firstName: null,
  lastName: null,
  email: null,
  avatarPath: null,
};
const child = { ...job, sourceNumber: 'ALT-5', projectId: project.id, project, assignments: [assignment] };
const route = {
  currentUserId: assignment.userId,
  jobNumber: 'AUF-2026-155',
  expectedProjectNumber: 'PR%2F007',
};

test('only the employee project marks its child link as a return to the project', () => {
  for (const role of ['employee', 'admin', 'buero'] as const) {
    const html = renderJob(
      role,
      <ProjectDetailChildJobsCard
        jobs={[child]}
        project={project}
        isAdminOrManager={role !== 'employee'}
        onAssignJobs={() => {}}
        membersFailed={false}
      />,
    );
    const path = '/auftraege/projekt/PR%2F007/AUF-2026-155';
    expect(html).toContain(`href="${path}${role === 'employee' ? '?von=projekt' : ''}"`);
  }
});

test('wrong parent and unassigned requests leave before reading work or scope, standalone redirects to the child', async () => {
  const lookup = spyOn(jobs, 'getJobByNumber').mockResolvedValue({ success: true, job: child });
  const pack = spyOn(sources, 'loadFieldWorkPackData').mockRejectedValue(new Error('unexpected pack read'));
  const scope = spyOn(orders, 'readJobScope').mockRejectedValue(new Error('unexpected scope read'));
  try {
    for (const [request, destination] of [
      [{ ...route, expectedProjectNumber: 'PR-008' }, '/auftraege'],
      [{ ...route, currentUserId: 'other' }, '/auftraege'],
      [{ ...route, query: { von: 'projekt' }, expectedProjectNumber: 'PR-008' }, '/auftraege'],
      [{ ...route, query: { von: 'heute' }, currentUserId: 'other' }, '/auftraege'],
      [
        { currentUserId: route.currentUserId, jobNumber: route.jobNumber },
        '/auftraege/projekt/PR%2F007/AUF-2026-155',
      ],
      [
        {
          currentUserId: route.currentUserId,
          jobNumber: route.jobNumber,
          query: { von: 'heute', field_transition: 'updated' },
        },
        '/auftraege/projekt/PR%2F007/AUF-2026-155?von=heute&field_transition=updated',
      ],
    ] as const) {
      await expect(FieldWorkPackPage(request)).rejects.toMatchObject({
        digest: `NEXT_REDIRECT;replace;${destination};307;`,
      });
    }
    expect(pack).not.toHaveBeenCalled();
    expect(scope).not.toHaveBeenCalled();
  } finally {
    scope.mockRestore();
    pack.mockRestore();
    lookup.mockRestore();
  }
});

function failedSections(record: typeof job): sources.FieldWorkPackData {
  const failed = { success: false, error: 'load_failed' } as const;
  return {
    fieldJob: projectFieldWorkPackJob(record),
    instructionItemsResult: failed,
    documentsResult: failed,
    materialLinesResult: failed,
    lifecycleResult: failed,
    artifactsResult: failed,
    timeResult: failed,
    dispatchResult: failed,
    handoverStatusResult: failed,
    equipmentResult: failed,
    serviceContextResult: failed,
    maintenanceContextResult: failed,
    siteAccessProposalRead: { ok: false },
    instructionItems: [],
    documents: [],
    materialLines: [],
    timeEntries: [],
    currentUserActor: assignment,
    readOnly: true,
    dispatchCards: undefined,
    evidenceRequirements: [],
    timeEntryOptions: [],
    recordedVisit: NO_RECORDED_VISIT,
  };
}

test('the field path returns to the day, the assigned parent or the list exactly once', async () => {
  const list = '/auftraege';
  const parent = '/auftraege/projekt/PR%2F007';
  const day = '/dashboard';
  const lookup = spyOn(jobs, 'getJobByNumber');
  const pack = spyOn(sources, 'loadFieldWorkPackData');
  const scope = spyOn(orders, 'readJobScope').mockResolvedValue({ success: true, scope: [] });
  const time = spyOn(clock, 'FieldWorkPackTimeSection').mockImplementation(() => <></>);
  try {
    for (const nested of [false, true]) {
      const record = nested ? child : { ...job, assignments: [assignment] };
      lookup.mockResolvedValue({ success: true, job: record });
      pack.mockResolvedValue(failedSections(record));
      const request = nested ? route : { jobNumber: route.jobNumber, currentUserId: route.currentUserId };
      const direct = nested ? [list, parent] : [list];
      for (const von of [
        undefined,
        'heute',
        'projekt',
        '',
        '/dashboard',
        'https://example.org',
        ['heute', 'projekt'],
      ]) {
        const html = renderJob('employee', await FieldWorkPackPage({ ...request, query: { von } }));
        const links: (string | null)[] = [];
        new HTMLRewriter()
          .on('nav[aria-label="Pfad"] a', {
            element(link) {
              links.push(link.getAttribute('href'));
            },
          })
          .transform(html);
        const expected =
          von === 'heute' ? [day, ...direct] : von === 'projekt' && nested ? [parent, list] : direct;
        expect(links).toEqual(expected);
      }
    }
  } finally {
    time.mockRestore();
    scope.mockRestore();
    pack.mockRestore();
    lookup.mockRestore();
  }
});

test('the field record keeps its parent link, job scope and reference when a section fails', async () => {
  const presence = { job: true, project: false, extras: false };
  const lookup = spyOn(jobs, 'getJobByNumber').mockResolvedValue({
    success: true,
    job: child,
    orders: presence,
  });
  const pack = spyOn(sources, 'loadFieldWorkPackData').mockResolvedValue(failedSections(child));
  const scope = spyOn(orders, 'readJobScope').mockResolvedValue({
    success: true,
    scope: [
      {
        workKind: 'job',
        offerNumber: 'A-1',
        change: false,
        timeAndMaterial: false,
        sections: [{ number: '1', title: 'Thermostat tauschen', lines: [] }],
      },
    ],
  });
  const time = spyOn(clock, 'FieldWorkPackTimeSection').mockImplementation(() => <></>);
  try {
    const html = renderJob('employee', await FieldWorkPackPage(route));
    expect(pack).toHaveBeenCalledWith(child, assignment.userId, assignment);
    expect(scope).toHaveBeenCalledWith(child.id, presence);
    expect(html).toContain('data-pattern="record-page"');
    expect(html).toContain('href="/auftraege/projekt/PR%2F007"');
    expect(html).toContain('href="/auftraege"');
    expect(html).toContain(project.name);
    expect(html).toContain(project.projectNumber);
    expect(html).toContain(child.sourceNumber);
    expect(html).toContain('Thermostat tauschen');
    expect(html).toContain('Erneut versuchen');
  } finally {
    time.mockRestore();
    scope.mockRestore();
    pack.mockRestore();
    lookup.mockRestore();
  }
});
