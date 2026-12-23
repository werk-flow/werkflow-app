import { AnfragenContentSkeleton } from '@/components/anfragen/anfragen-content';
import { REQUEST_LIST } from '@/components/anfragen/request-list-copy';
import { ListPage } from '@/components/shared/list-page';

export function AnfragenPageSkeleton() {
  return (
    <ListPage
      summary={null}
      title={REQUEST_LIST.title}
      primary={{ kind: 'loading', docked: true, label: REQUEST_LIST.create }}
    >
      <AnfragenContentSkeleton />
    </ListPage>
  );
}
