'use client';

import { RequestResults, RequestRowsSkeleton } from '@/components/anfragen/request-list-frame';
import { REQUEST_LIST } from '@/components/anfragen/request-list-copy';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';

export function AnfragenContentSkeleton() {
  return (
    <RequestResults
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: <RequestRowsSkeleton /> }}
      detail={<ListPreviewSkeleton />}
    />
  );
}

export function AnfragenPageSkeleton() {
  return (
    <ListPageSkeleton
      summary={null}
      title={REQUEST_LIST.title}
      primary={{ label: REQUEST_LIST.create, docked: true }}
    >
      <AnfragenContentSkeleton />
    </ListPageSkeleton>
  );
}
