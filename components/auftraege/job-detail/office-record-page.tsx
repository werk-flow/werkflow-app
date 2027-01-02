'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ServerHtmlUntilLoaded } from './server-html-until-loaded';

/**
 * Organization, person and address of this answer, from the server: only the same three keep the last
 * record after a failed read, and another one starts the page anew.
 */
type ReadKey = { readKey: string };

/** What the route hands over: the page of a record, or what stands in after its own read failed. */
export type OfficeRecordProps<Page> =
  | (Page & ReadKey & { failure?: undefined })
  | (ReadKey & { failure: ReactElement });

/**
 * The office's page of one record, a download of its own. After a failed refresh the last read of the record
 * stays, marked as outdated. `framed` puts the content of `page` into its frame, or the failure in its place.
 */
export function useOfficeRecord<Page extends ReadKey & { failure?: undefined }>(
  props: Page | (ReadKey & { failure: ReactElement }),
  load: () => Promise<unknown>,
) {
  const { shown, stale } = useGroupRead(props.failure === undefined ? props : null, props.readKey);
  return {
    page: shown && { ...shown, pageStale: stale.stale },
    framed: (content: ReactElement | null) =>
      content ? (
        <StaleRegion key={props.readKey} fill stale={stale.stale} onRetry={stale.onRetry}>
          <ServerHtmlUntilLoaded load={load}>{content}</ServerHtmlUntilLoaded>
        </StaleRegion>
      ) : (
        (props.failure ?? null)
      ),
  };
}

/**
 * Beside a page's data: starts the office page's download from wherever the office opens the record. It
 * starts while rendering, because the page's reads hold back every effect. The route's `loading.tsx`
 * must not contain it: an `import()` there gives the loading view a file of its own.
 */
export function useOfficeDownload(download: () => void) {
  const { activeOrg } = useOrganization();
  if (activeOrg !== null && canDoOfficeWork(activeOrg.role)) download();
}
