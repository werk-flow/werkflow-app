'use client';

import { lazy, type ComponentProps, type ReactElement } from 'react';
import dynamic from 'next/dynamic';

import { useOrganization } from '@/components/organization/organization-context';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { downloadJobDetailContent, loadJobDetailContent } from './job-detail-content-download';
import { ServerHtmlUntilLoaded } from './server-html-until-loaded';

// The field worker opens the same address and gets another page. All client code an address
// reaches statically shares one chunk list, which the worker's job list prefetches, so a static
// import put the whole office page into every field cold start (`lab.field.cold-start`).
// Without a `loading` part it opens no boundary of its own: while the code is under way, the
// route's loading view stays. The import stands inside `dynamic(…)`, so Next names its files in the
// page itself and the browser fetches them with the HTML.
const JobDetailContent = dynamic(() => import('./job-detail-content').then((mod) => mod.JobDetailContent));

type OfficeJobPageProps = {
  /**
   * Organization, person and address of this answer, from the server: only the same three keep the last job
   * after a failed read, and another one starts the page anew.
   */
  readKey: string;
} & (Omit<ComponentProps<typeof JobDetailContent>, 'pageStale'> | { failure: ReactElement });

/** The office's job page. After a failed refresh the last read of this job stays, marked as outdated. */
export function OfficeJobPage(props: OfficeJobPageProps) {
  const { shown, stale } = useGroupRead('failure' in props ? null : props, props.readKey);
  if (!shown) return 'failure' in props ? props.failure : null;
  return (
    <StaleRegion key={props.readKey} fill {...stale}>
      <ServerHtmlUntilLoaded load={loadJobDetailContent}>
        <JobDetailContent {...shown} pageStale={stale.stale} />
      </ServerHtmlUntilLoaded>
    </StaleRegion>
  );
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
