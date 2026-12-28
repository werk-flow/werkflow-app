'use client';

import { useParams } from 'next/navigation';
import { RecordNavigation } from '@/components/shared/record-title';
import type { ReactNode } from 'react';

import { SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { AreaNav } from '@/components/shared/area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

// Cases and equipment own their record headers and scroll areas. Keep navigation context
// across the list and the record so either can supply the next title.
export default function ServiceLayout({ children }: { children: ReactNode }) {
  const params = useParams();
  return (
    <RecordNavigation>
      {params?.caseNumber || params?.equipmentNumber ? (
        children
      ) : (
        <PageShell>
          <PageHeader
            title="Service"
            nav={<AreaNav items={SERVICE_NAV_ITEMS} ariaLabel="Servicebereiche" />}
          />
          <PageBody>{children}</PageBody>
        </PageShell>
      )}
    </RecordNavigation>
  );
}
