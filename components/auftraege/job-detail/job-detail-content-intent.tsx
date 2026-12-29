'use client';

import type { PointerEvent, ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { downloadJobDetailContent } from './job-detail-content-download';

const intent = rowIntentPrefetch(downloadJobDetailContent);

/** Inside a list below. React also bubbles events here from dialogs and menus, which stand elsewhere in the document. */
function isOverList(root: Element, target: EventTarget) {
  const table = target instanceof Element ? target.closest('table') : null;
  return table !== null && root.contains(table);
}

/**
 * Starts the office job page's download when someone from the office points at a list below or
 * focuses in it. The worker's job page is another one, so the worker's list starts nothing.
 */
export function JobDetailContentIntent({ children }: { children: ReactNode }) {
  const { activeOrg } = useOrganization();
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <div
      className="contents"
      onPointerMove={(event: PointerEvent<HTMLElement>) => {
        if (office && isOverList(event.currentTarget, event.target)) intent.onPointerMove(event);
      }}
      onPointerLeave={intent.onPointerLeave}
      onFocus={(event) => {
        if (office && isOverList(event.currentTarget, event.target)) intent.onFocus();
      }}
    >
      {children}
    </div>
  );
}
