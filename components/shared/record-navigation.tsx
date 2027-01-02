'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';

/** The page's loading view when it is not the usual one: a `form`, or a record that is `waiting` for a decision. */
type PreviewShape = 'form' | 'waiting';
type Preview = { href: string; title: string; orgId: string; shape?: PreviewShape | undefined };
const PreviewContext = createContext<Preview | null>(null);
const RememberContext = createContext<((href: string, title: string, shape?: PreviewShape) => void) | null>(
  null,
);

/** A control can supply the next page’s first frame across sections, within one organization. */
export function RecordNavigation({ children }: { children: ReactNode }) {
  const { activeOrgId, isSwitchingOrg } = useOrganization();
  const [preview, setPreview] = useState<Preview | null>(null);
  const pathname = usePathname();
  const current =
    !isSwitchingOrg && preview?.orgId === activeOrgId && preview.href === pathname ? preview : null;
  function remember(href: string, title: string, shape?: PreviewShape) {
    if (activeOrgId && !isSwitchingOrg) setPreview({ href, title, orgId: activeOrgId, shape });
  }
  // The control sets the selection before the route changes. Discard it on any other navigation.
  const [previousPath, setPreviousPath] = useState(pathname);
  if (previousPath !== pathname) setPreviousPath(pathname);
  if (preview && (isSwitchingOrg || preview.orgId !== activeOrgId || (previousPath !== pathname && !current)))
    setPreview(null);
  return (
    <RememberContext.Provider value={remember}>
      <PreviewContext.Provider value={current}>{children}</PreviewContext.Provider>
    </RememberContext.Provider>
  );
}

export function useRecordNavigation() {
  return useContext(RememberContext);
}

/** What the control that opened this page said about it, for a loading view of another shape. */
export function useRecordPreview() {
  return useContext(PreviewContext);
}
