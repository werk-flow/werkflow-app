'use client';

import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useKeptRow } from '@/components/shared/list-preview';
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
  organizationId?: string,
  localPendingIds?: ReadonlySet<string>,
) {
  const wide = useMediaQuery('(min-width: 96rem)');
  // A temporary row has no record to read, and a settling row still awaits its server version.
  const confirmed = localPendingIds?.size
    ? entries.filter((entry) => !localPendingIds.has(entryId(entry)))
    : entries;
  const { current, choose } = useKeptRow(confirmed, entryId, scope);
  const [closed, setClosed] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const open = useCallback(
    (id: string) => {
      if (localPendingIds?.has(id)) return;
      choose(id);
      setClosed(false);
    },
    [choose, localPendingIds],
  );
  const selected = wide && !closed ? current : undefined;
  return {
    onPreview: wide && entries.length ? open : undefined,
    selectedId: selected && entryId(selected),
    link,
    detail: selected ? (
      <Suspense fallback={<ListPreviewSkeleton />}>
        <Preview
          entry={selected}
          organizationId={organizationId}
          clientMap={clientMap}
          onClose={() => {
            link.current?.focus({ preventScroll: true });
            setClosed(true);
          }}
        />
      </Suspense>
    ) : undefined,
  };
}

export type WorkRowPreview = Pick<ReturnType<typeof useWorkListPreview>, 'onPreview' | 'selectedId' | 'link'>;
