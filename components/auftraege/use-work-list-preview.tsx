'use client';

import { lazy, Suspense, useCallback } from 'react';
import { useRowPreview } from '@/components/shared/list-preview';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';

const Preview = lazy(() => import('./work-list-preview'));

function entryId(entry: UnifiedListEntry): string {
  return entry.type === 'project' ? entry.project.id : entry.job.id;
}

/** Hold only an id. A changed assignment replaces both the visible row and its preview in the same render. */
export function useWorkListPreview(
  entries: UnifiedListEntry[],
  clientMap: Record<string, string>,
  scope: string,
  organizationId: string | undefined,
  localPendingIds: ReadonlySet<string>,
) {
  // The shared preview starts open until the page hydrates; waiting for the width keeps its code off phones.
  const wide = useMediaQuery('(min-width: 96rem)');
  // Temporary and settling rows have no confirmed version to preview.
  const confirmed = localPendingIds.size
    ? entries.filter((entry) => !localPendingIds.has(entryId(entry)))
    : entries;
  const { current, opener, preview, close } = useRowPreview<UnifiedListEntry, HTMLAnchorElement>(
    confirmed,
    entryId,
    scope,
  );
  // Consume the click on a pending row so it cannot open a different preview or navigate.
  const open = useCallback(
    (id: string) => localPendingIds.has(id) || Boolean(preview?.(id)),
    [localPendingIds, preview],
  );
  const selected = wide ? current : undefined;
  return {
    onPreview: wide && entries.length && preview ? open : undefined,
    selectedId: selected && entryId(selected),
    link: opener,
    detail: selected ? (
      <Suspense fallback={<ListPreviewSkeleton />}>
        <Preview organizationId={organizationId} entry={selected} clientMap={clientMap} onClose={close} />
      </Suspense>
    ) : undefined,
  };
}

export type WorkRowPreview = Pick<ReturnType<typeof useWorkListPreview>, 'onPreview' | 'selectedId' | 'link'>;
