'use client';

import { lazy, Suspense, useMemo } from 'react';

import { useRowPreview } from '@/components/shared/list-preview';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { CustomerListItem } from '@/lib/clients/list-page';

const Preview = lazy(() => import('./customer-preview'));

/** The customers that stand in the list, as its live rows report them. */
export type PreviewedCustomers = {
  /** The view, page and search they belong to. */
  scope: string;
  clients: readonly CustomerListItem[];
  /** The list's last refresh failed, so a number in it may be outdated. */
  stale: boolean;
  onRetry: () => Promise<void>;
};

/**
 * The customer beside the list: the first row's, until another is chosen. `loaded` holds the page's own rows
 * until the list has reported, and is null after a failed read.
 */
export function useCustomerPreview(
  listed: PreviewedCustomers | null,
  loaded: readonly CustomerListItem[] | null,
  scope: string,
  archived: boolean,
) {
  const live = listed?.scope === scope ? listed : undefined;
  const { current, opener, preview, close } = useRowPreview(
    live?.clients ?? loaded,
    (client) => client.id,
    scope,
  );
  // False until the page has hydrated, so a narrow screen neither loads the code nor reads.
  const wide = useMediaQuery('(width >= 96rem)');
  // One identity, so the memoized table does not draw again with the page.
  const rows = useMemo(() => ({ current, opener, preview }), [current, opener, preview]);
  const detail = current && (
    <Suspense fallback={<ListPreviewSkeleton />}>
      {wide ? (
        // A new customer starts a new read: the answer for the one before is dropped with its view.
        <Preview
          key={current.id}
          client={current}
          archived={archived}
          outdated={live?.stale ? live.onRetry : undefined}
          onClose={close}
        />
      ) : (
        <ListPreviewSkeleton />
      )}
    </Suspense>
  );
  return { preview: rows, detail };
}
