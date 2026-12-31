import { expect, spyOn, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';

import StandaloneJobLoading, { JobDetailLoading } from '@/app/(app)/auftraege/[jobNumber]/loading';
import ProjectDetailLoading from '@/app/(app)/auftraege/projekt/[projectNumber]/(page)/loading';
import * as download from '@/components/auftraege/job-detail/job-detail-content-download';
import * as projectDownload from '@/components/auftraege/project-detail/office-project-download';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { inertRouter } from '@/lib/testing/inert-router';

const ORGANIZATION = '94000000-0000-4000-8000-000000000001';
const views = [StandaloneJobLoading, JobDetailLoading, ProjectDetailLoading];

function shownTo(role: 'buero' | 'employee', View: () => ReactElement) {
  return (
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <OrganizationProvider
          initialMemberships={[
            {
              orgId: ORGANIZATION,
              name: 'Musterbetrieb',
              uniqueCode: 'MB01',
              role,
              joinedAt: '2026-01-05T08:00:00.000Z',
            },
          ]}
          initialActiveOrgId={ORGANIZATION}
          initialActiveOrgCookieNeedsSync={false}
        >
          <View />
        </OrganizationProvider>
      </BannerProvider>
    </AppRouterContext.Provider>
  );
}

// `lazy` keeps its answer for the whole process, and another test file may already have asked for it.
const ISOLATED = process.env.OFFICE_JOB_LOADING_ISOLATED === '1';

test.skipIf(ISOLATED)('the loading views of a job and a project pass in an isolated process', async () => {
  const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
    env: { ...process.env, OFFICE_JOB_LOADING_ISOLATED: '1' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [status, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(status, `${stdout}\n${stderr}`).toBe(0);
  expect(stderr).toContain('1 pass');
});

test.skipIf(!ISOLATED)(
  "a field worker's loading view downloads nothing of the office's, and the office's starts light",
  async () => {
    using loadJob = spyOn(download, 'loadJobDetailContent');
    using loadProject = spyOn(projectDownload, 'loadOfficeProject');
    const field = views.map((View) => renderToStaticMarkup(shownTo('employee', View)));
    for (const load of [loadJob, loadProject])
      expect(load, 'downloads started for a field worker').not.toHaveBeenCalled();

    // React marks a view that still waits, so only the frame inside is compared.
    const waiting = views.map((View) => renderToStaticMarkup(shownTo('buero', View)));
    for (const load of [loadJob, loadProject]) expect(load).toHaveBeenCalledTimes(1);
    for (const [index, markup] of waiting.entries()) {
      expect(markup).toContain('data-slot="skeleton"');
      expect(markup).toContain(field[index] ?? 'missing');
    }

    for (const View of views) {
      const markup = await renderToReadableStream(shownTo('buero', View));
      await markup.allReady;
      expect(await new Response(markup).text(), 'the finished office view').toContain('Material planen');
    }
  },
);
