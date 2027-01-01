'use client';

import {
  lazy,
  Suspense,
  type ComponentProps,
  type ComponentType,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { RecordLoadingFrame } from '@/components/shared/record-loading-frame';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { downloadJobDetailContent, loadJobDetailContent } from './job-detail-content-download';

const intent = rowIntentPrefetch(downloadJobDetailContent);

/** Inside a list below. React also bubbles events here from dialogs and menus, which stand elsewhere in the document. */
function isOverList(root: Element, target: EventTarget) {
  const table = target instanceof Element ? target.closest('table') : null;
  return table !== null && root.contains(table);
}

/**
 * Starts the office job page's download when someone from the office points at a list below or
 * focuses in it. The worker's job page is another one, so the worker's list starts nothing.
 */
export function JobDetailContentIntent({ children }: { children: ReactNode }) {
  const { activeOrg } = useOrganization();
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <div
      className="contents"
      onPointerMove={(event: PointerEvent<HTMLElement>) => {
        if (office && isOverList(event.currentTarget, event.target)) intent.onPointerMove(event);
      }}
      onPointerLeave={intent.onPointerLeave}
      onFocus={(event) => {
        if (office && isOverList(event.currentTarget, event.target)) intent.onFocus();
      }}
    >
      {children}
    </div>
  );
}

type OfficeLoading = ComponentType<{ nested?: boolean }>;

// The full loading view comes out of the same download, so no field worker carries it either. React
// keeps a rejected `lazy` for good and throws it at every later job, so a failed download answers
// with the light frame instead: the page downloads again and reports the failure itself.
const FullOfficeJobLoading = lazy<OfficeLoading>(() =>
  loadJobDetailContent().then(
    (mod) => ({ default: mod.JobRecordLoading }),
    () => ({ default: RecordLoadingFrame }),
  ),
);

/**
 * The office's loading view of a job: its light frame until the full one is there. It stands in this
 * file because the jobs' layout has loaded it before any click. From a file of its own, the loading
 * view would first download that file (`lab.office.job-open`).
 */
export function OfficeJobLoading(props: ComponentProps<OfficeLoading>) {
  return (
    <Suspense fallback={<RecordLoadingFrame {...props} />}>
      <FullOfficeJobLoading {...props} />
    </Suspense>
  );
}
