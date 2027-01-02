'use client';

import { lazy, Suspense } from 'react';

import { useRowPreview } from '@/components/shared/list-preview';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { InvoiceListQuery } from '@/lib/invoices/list-page';
import type { InvoiceListEntry } from '@/lib/invoices/types';

const Preview = lazy(() => import('./invoice-preview'));

/** The invoice beside the list: the first row's, until another is chosen. `entries` is null after a failed read. */
export function useInvoicePreview(entries: readonly InvoiceListEntry[] | null, query: InvoiceListQuery) {
  const preview = useRowPreview(entries, (entry) => entry.id, JSON.stringify(query));
  // False until the page has hydrated, so a narrow screen neither loads the code nor reads.
  const wide = useMediaQuery('(width >= 96rem)');
  const { current, close } = preview;
  const detail = current && (
    <Suspense fallback={<ListPreviewSkeleton />}>
      {wide ? <Preview entry={current} onClose={close} /> : <ListPreviewSkeleton />}
    </Suspense>
  );
  return { preview, detail };
}
