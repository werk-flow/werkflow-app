'use client';

import { lazy, type ComponentProps } from 'react';
import dynamic from 'next/dynamic';

import { useOfficeDownload, useOfficeRecord, type OfficeRecordProps } from '../job-detail/office-record-page';
import { downloadOfficeProject, loadOfficeProject } from './office-project-download';

// An assigned employee opens the same address and gets another page, so the office's stays out of
// what the address reaches statically (`../job-detail/job-detail-content-loader.tsx` says why).
const OfficeProjectContent = dynamic(() =>
  import('./office-project-content').then((mod) => mod.OfficeProjectContent),
);

type OfficeProjectPageProps = OfficeRecordProps<
  Omit<ComponentProps<typeof OfficeProjectContent>, 'pageStale'>
>;

/** The office's project page. */
export function OfficeProjectPage(props: OfficeProjectPageProps) {
  const { page, framed } = useOfficeRecord(props, loadOfficeProject);
  return framed(page && <OfficeProjectContent {...page} />);
}

export const ProjectOrdersSection = dynamic(() =>
  import('./office-project-content').then((mod) => mod.JobOrdersSection),
);
export const ProjectChargingBasisSection = dynamic(() =>
  import('./office-project-content').then((mod) => mod.JobChargingBasisSection),
);

export const OfficeProjectLoading = lazy(() =>
  loadOfficeProject().then((mod) => ({ default: mod.ProjectRecordLoading })),
);

export function OfficeProjectDownload() {
  useOfficeDownload(downloadOfficeProject);
  return null;
}
