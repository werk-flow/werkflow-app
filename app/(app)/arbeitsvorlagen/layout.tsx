import { Plus } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';

import { TEMPLATE_PRIMARY, TemplateSummary } from '@/components/arbeitsvorlagen/template-list-frame';
import { WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { WorkTemplatesPageSkeleton } from '@/components/loading-states/work-templates-page-skeleton';
import { ListPageFrame } from '@/components/shared/list-page-frame';
import { PageHeaderSlotProvider } from '@/components/shared/page-action';
import { requireTemplateOrganization } from './template-organization';

async function TemplateListFrame({ children }: { children: ReactNode }) {
  const activeOrgId = await requireTemplateOrganization();
  return (
    <PageHeaderSlotProvider key={activeOrgId}>
      <ListPageFrame
        icon={<Plus aria-hidden="true" />}
        title="Arbeitsvorlagen"
        summary={<TemplateSummary />}
        nav={<WorkAreaNav />}
        primary={{ kind: 'create', ...TEMPLATE_PRIMARY }}
      >
        {children}
      </ListPageFrame>
    </PageHeaderSlotProvider>
  );
}

// Keep the prefetched frame in the layout's chunk group. The page alone needs the interactive list.
export default function WorkTemplatesLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<WorkTemplatesPageSkeleton />}>
      <TemplateListFrame>{children}</TemplateListFrame>
    </Suspense>
  );
}
