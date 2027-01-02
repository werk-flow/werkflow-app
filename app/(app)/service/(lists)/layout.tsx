'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { AreaNav } from '@/components/shared/area-nav';
import { ListPage } from '@/components/shared/list-page';
import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';

// Wartung alone has rarer actions, so the other lists do not load their menu and dialog.
const MaintenanceMenu = dynamic(
  () => import('@/components/service/maintenance-menu').then((module) => module.MaintenanceMenu),
  { loading: () => <IconButtonSkeleton /> },
);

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
        menu={pathname === '/service/wartung' ? <MaintenanceMenu /> : null}
        primary={action ? { kind: 'create', label: action, docked: true } : null}
      >
        {children}
      </ListPage>
    </PageHeaderSlotProvider>
  );
}
