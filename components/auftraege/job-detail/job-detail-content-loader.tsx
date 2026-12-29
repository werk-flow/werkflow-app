'use client';

import type { ComponentType } from 'react';
import dynamic from 'next/dynamic';

import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { downloadJobDetailContent } from './job-detail-content-download';

/**
 * `dynamic` without its build step. An `import()` written inside `dynamic(…)` becomes another
 * module than the one the job list downloads, with files of its own: the click downloaded 22 KB a
 * second time (`lab.office.job-open`).
 */
function separateDownload<Props>(load: () => Promise<ComponentType<Props>>): ComponentType<Props> {
  return dynamic(load);
}

// The field worker opens the same address and gets another page. All client code an address
// reaches statically shares one chunk list, which the worker's job list prefetches, so a static
// import put the whole office page into every field cold start (`lab.field.cold-start`).
// Without a `loading` part it opens no boundary of its own: while the code is under way, the
// route's loading view stays.
export const JobDetailContent = separateDownload(() =>
  import('./job-detail-content').then((mod) => mod.JobDetailContent),
);

/**
 * Beside the job page's data: starts the office page's download from wherever the office opens a
 * job. It starts while rendering, because the page's reads hold back every effect. The route's
 * `loading.tsx` must not contain it: an `import()` there gives the loading view a file of its own.
 */
export function JobDetailContentDownload() {
  const { activeOrg } = useOrganization();
  if (activeOrg !== null && canDoOfficeWork(activeOrg.role)) downloadJobDetailContent();
  return null;
}
