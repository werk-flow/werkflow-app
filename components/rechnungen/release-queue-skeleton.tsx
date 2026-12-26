'use client';

import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import {
  RELEASE_PAGE,
  ReleaseRowsSkeleton,
  UNREMARKABLE_GROUP,
  UNUSUAL_GROUP,
  releaseLabel,
} from './release-queue-frame';

export function InvoiceReleasePageSkeleton() {
  const group = {
    count: null,
    state: { kind: 'loading' as const, skeleton: <ReleaseRowsSkeleton /> },
  };
  return (
    <ListPageSkeleton
      title={RELEASE_PAGE.title}
      back={RELEASE_PAGE.back}
      summary={RELEASE_PAGE.summary}
      primary={{ label: releaseLabel(2, 2), docked: true }}
    >
      <div role="status" aria-label="Freigabe wird geladen">
        <ListContentFrame
          results={[
            { ...UNREMARKABLE_GROUP, ...group },
            { ...UNUSUAL_GROUP, ...group },
          ]}
        />
      </div>
    </ListPageSkeleton>
  );
}
