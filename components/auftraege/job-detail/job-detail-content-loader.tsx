'use client';

import type { ComponentProps } from 'react';
import dynamic from 'next/dynamic';

import { downloadJobDetailContent, loadJobDetailContent } from './job-detail-content-download';
import { useOfficeDownload, useOfficeRecord, type OfficeRecordProps } from './office-record-page';

// The field worker opens the same address and gets another page. All client code an address
// reaches statically shares one chunk list, which the worker's job list prefetches, so a static
// import put the whole office page into every field cold start (`lab.field.cold-start`).
// Without a `loading` part it opens no boundary of its own: while the code is under way, the
// route's loading view stays. The import stands inside `dynamic(…)`, so Next names its files in the
// page itself and the browser fetches them with the HTML.
const JobDetailContent = dynamic(() => import('./job-detail-content').then((mod) => mod.JobDetailContent));

/** What a route reads for the office's job page. */
export type OfficeJobContent = Omit<ComponentProps<typeof JobDetailContent>, 'pageStale'>;

/** The office's job page. */
export function OfficeJobPage(props: OfficeRecordProps<{ content: OfficeJobContent }>) {
  const { page, framed } = useOfficeRecord(props, loadJobDetailContent);
  return framed(page && <JobDetailContent {...page.content} pageStale={page.pageStale} />);
}

// The page hands these two over as finished parts, so it names them itself. They come out of the
// same download: only the office sees a job's orders and its Abrechnungsgrundlage.
export const WorkOrdersSection = dynamic(() =>
  import('./job-detail-content').then((mod) => mod.WorkOrdersSection),
);
export const WorkChargingBasisSection = dynamic(() =>
  import('./job-detail-content').then((mod) => mod.WorkChargingBasisSection),
);

/**
 * Beside the job page's data: starts the office page's download from wherever the office opens a
 * job. It starts while rendering, because the page's reads hold back every effect. The route's
 * `loading.tsx` must not import this file: the loading view would then download it after the click
 * (`OfficeJobLoading` in `job-detail-content-intent.tsx`).
 */
export function JobDetailContentDownload() {
  useOfficeDownload(downloadJobDetailContent);
  return null;
}
