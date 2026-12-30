'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { AreaNav } from '@/components/shared/area-nav';
import { ListPage } from '@/components/shared/list-page';
import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';

export default function ServiceListsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const action = SERVICE_NAV_ITEMS.find(({ href }) => href === pathname)?.create;
  return (
    <PageHeaderSlotProvider>
      <ListPage
        title="Service"
        createScope={pathname}
        nav={<AreaNav items={SERVICE_NAV_ITEMS} ariaLabel="Servicebereiche" />}
        summary={action ? <PageHeaderSlot summary /> : undefined}
        primary={action ? { kind: 'create', label: action, docked: true } : null}
      >
        {children}
      </ListPage>
    </PageHeaderSlotProvider>
  );
}
