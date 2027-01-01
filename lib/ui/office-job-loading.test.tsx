import { expect, spyOn, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ReactElement } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';

import StandaloneJobLoading, { JobDetailLoading } from '@/app/(app)/auftraege/[jobNumber]/loading';
import ProjectDetailLoading from '@/app/(app)/auftraege/projekt/[projectNumber]/(page)/loading';
import { RecordLoadingFrame } from '@/components/shared/record-loading-frame';
import * as download from '@/components/auftraege/job-detail/job-detail-content-download';
import * as projectDownload from '@/components/auftraege/project-detail/office-project-download';
import { JOB_BACK } from '@/components/auftraege/job-detail/job-record-labels';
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

// `lazy` keeps its answer for the whole process, so each course of the download gets its own.
const COURSE = process.env.OFFICE_JOB_LOADING_COURSE;

test.skipIf(COURSE !== undefined).each(['arrives', 'fails'])(
  'the loading views of a job and a project pass in an isolated process when the download %s',
  async (course) => {
    const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, OFFICE_JOB_LOADING_COURSE: course },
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
  },
);

const FRAMES = [
  <RecordLoadingFrame key="job" />,
  <RecordLoadingFrame key="nested" record="project-job" />,
  <RecordLoadingFrame key="project" record="project" />,
].map((frame) => renderToStaticMarkup(frame));

// A field worker's project page uses the record's columns too, so only the way back tells the two apart.
const OFFICE_BACK = `>${JOB_BACK.label}<`;

async function finished(View: () => ReactElement) {
  const markup = await renderToReadableStream(shownTo('buero', View));
  await markup.allReady;
  return new Response(markup).text();
}

test.skipIf(COURSE !== 'arrives')(
  "a field worker's loading view downloads nothing of the office's, and the office starts in its own columns",
  async () => {
    using loadJob = spyOn(download, 'loadJobDetailContent');
    using loadProject = spyOn(projectDownload, 'loadOfficeProject');
    const field = views.map((View) => renderToStaticMarkup(shownTo('employee', View)));
    for (const load of [loadJob, loadProject])
      expect(load, 'downloads started for a field worker').not.toHaveBeenCalled();
    for (const markup of field) expect(markup).not.toContain(OFFICE_BACK);

    // React marks a view that still waits, so only the frame inside is compared.
    const waiting = views.map((View) => renderToStaticMarkup(shownTo('buero', View)));
    for (const load of [loadJob, loadProject]) expect(load).toHaveBeenCalledTimes(1);
    for (const [index, markup] of waiting.entries()) {
      expect(markup, 'the office view while its code is under way').toContain(FRAMES[index] ?? 'missing');
      expect(markup).not.toContain(field[index] ?? 'missing');
    }

    for (const View of views) {
      const markup = await finished(View);
      for (const part of [OFFICE_BACK, 'Material planen'])
        expect(markup, 'the finished view').toContain(part);
    }
  },
);

test.skipIf(COURSE !== 'fails')(
  'a failed download of the office code leaves the light frame at this job and at the next one',
  async () => {
    const offline = new Error('offline');
    using loadJob = spyOn(download, 'loadJobDetailContent').mockRejectedValue(offline);
    using loadProject = spyOn(projectDownload, 'loadOfficeProject').mockRejectedValue(offline);
    for (const frames of [FRAMES, FRAMES])
      for (const [index, View] of views.entries())
        expect(await finished(View)).toContain(frames[index] ?? 'missing');
    for (const load of [loadJob, loadProject]) expect(load).toHaveBeenCalled();
  },
);
