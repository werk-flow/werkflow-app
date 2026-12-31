'use client';

import { lazy, type ComponentProps } from 'react';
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

type OfficeJobPageProps = OfficeRecordProps<Omit<ComponentProps<typeof JobDetailContent>, 'pageStale'>>;

/** The office's job page. */
export function OfficeJobPage(props: OfficeJobPageProps) {
  const { page, framed } = useOfficeRecord(props, loadJobDetailContent);
  return framed(page && <JobDetailContent {...page} />);
}

// The page hands these two over as finished parts, so it names them itself. They come out of the
// same download: only the office sees a job's orders and its Abrechnungsgrundlage.
export const WorkOrdersSection = dynamic(() =>
  import('./job-detail-content').then((mod) => mod.WorkOrdersSection),
);
export const WorkChargingBasisSection = dynamic(() =>
  import('./job-detail-content').then((mod) => mod.WorkChargingBasisSection),
);

// The office's loading view waits for the same download, so no field worker carries it either.
// `RoleLoading` shows the light frame until it is there.
export const OfficeJobLoading = lazy(() =>
  loadJobDetailContent().then((mod) => ({ default: mod.JobRecordLoading })),
);

export function JobDetailContentDownload() {
  useOfficeDownload(downloadJobDetailContent);
  return null;
}
