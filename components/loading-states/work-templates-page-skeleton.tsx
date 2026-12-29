'use client';

import { WorkAreaNav } from '@/components/auftraege/work-area-nav';
import {
  TEMPLATE_PRIMARY,
  TemplateSummary,
  WorkTemplatesContentSkeleton,
} from '@/components/arbeitsvorlagen/template-list-frame';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

export { WorkTemplatesContentSkeleton };

export function WorkTemplatesPageSkeleton() {
  const { activeOrg } = useOrganization();
  if (!activeOrg || !canDoOfficeWork(activeOrg.role)) return <WorkTemplatesContentSkeleton />;
  return (
    <ListPageSkeleton
      title="Arbeitsvorlagen"
      nav={<WorkAreaNav />}
      summary={<TemplateSummary loading />}
      primary={TEMPLATE_PRIMARY}
    >
      <WorkTemplatesContentSkeleton />
    </ListPageSkeleton>
  );
}
