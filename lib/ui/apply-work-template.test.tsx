import { describe, expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JobDetailContent } from '@/components/auftraege/job-detail/job-detail-content';
import { ProjectDetailContent } from '@/components/auftraege/project-detail/project-detail-content';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import type { Job, JobWithDetails, Project } from '@/lib/jobs/types';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

const details = {
  currentUserId: job.createdBy,
  members: [],
  inventoryItems: [],
  inventoryLocations: [],
  initialArtifacts: [],
  instructionItems: [],
  lifecycleSnapshot: null,
  handoverWorkspace: 'not_reviewer' as const,
};

function offersTemplate(page: ReactElement) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <BannerProvider>
          <OrganizationProvider
            initialMemberships={[]}
            initialActiveOrgId={null}
            initialActiveOrgCookieNeedsSync={false}
          >
            <UserProfileProvider>{page}</UserProfileProvider>
          </OrganizationProvider>
        </BannerProvider>
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  ).includes('Vorlage anwenden');
}

function jobPage(work: JobWithDetails, manager = true) {
  return (
    <JobDetailContent
      {...details}
      isAdminOrManager={manager}
      job={work}
      documents={[]}
      materialLines={[]}
      requestEntries={[]}
    />
  );
}

function projectPage(executionStateOverride: Project['executionStateOverride'], jobs: Job[], manager = true) {
  const project: Project = {
    ...job,
    id: 'project',
    name: 'Heizung erneuern',
    projectNumber: 'PRJ-2026-001',
    statusOverride: null,
    executionStateOverride,
    executionOverrideReason: null,
    plannedStartDate: null,
    plannedEndDate: null,
  };
  return (
    <ProjectDetailContent
      {...details}
      isAdminOrManager={manager}
      project={project}
      jobs={jobs}
      client={null}
      derivedStatus={{ statusByJobs: 'nicht_begonnen', progress: 0, trafficLight: 'green' }}
      projectDocuments={[]}
      jobDocumentGroups={[]}
      materialSummary={{ directLines: [], jobGroups: [], totals: [] }}
      workLeadPanel={null}
      ledOverview={null}
      scopeSection={null}
    />
  );
}

describe('Vorlage anwenden', () => {
  const cases = [
    ['not_started', true],
    ['in_progress', true],
    ['interrupted', true],
    ['execution_complete', false],
    ['handed_over', false],
    ['cancelled', false],
  ] as const;

  for (const [state, offered] of cases) {
    const action = offered ? 'offers' : 'omits';
    test(`a job in ${state} ${action} the template`, () => {
      expect(offersTemplate(jobPage({ ...job, executionState: state }))).toBe(offered);
    });
    test(`a project set to ${state} ${action} the template`, () => {
      expect(offersTemplate(projectPage(state, [job]))).toBe(offered);
    });
  }

  const finished: JobWithDetails = { ...job, status: 'fertig', executionState: null };

  test('a finished legacy job offers no template', () => {
    expect(offersTemplate(jobPage(finished))).toBe(false);
  });

  test('a project without its own state offers no template when all jobs are done', () => {
    expect(
      offersTemplate(projectPage(null, [finished, { ...job, id: 'second', executionState: 'handed_over' }])),
    ).toBe(false);
  });

  test('one open job keeps the template available without a project override', () => {
    expect(offersTemplate(projectPage(null, [finished, { ...job, id: 'second' }]))).toBe(true);
  });

  test('employees have no template action even on open work', () => {
    expect(offersTemplate(jobPage(job, false))).toBe(false);
    expect(offersTemplate(projectPage(null, [job], false))).toBe(false);
  });
});
