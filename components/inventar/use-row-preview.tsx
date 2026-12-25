'use client';

import { useRef, useState, type ReactElement } from 'react';

import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientRead } from '@/hooks/use-client-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { ClosePreviewButton } from './row-preview';

// The preview beside a list of `/inventar` on a wide screen. It shows what the row was read with, so it opens
// without a request, and it is closed until somebody asks for it: the table then has the whole width.
// Its code follows once the page is drawn, and only where the window has room for it.

/**
 * Which row's preview is open. Another tab, page or company, a row that left the list and a narrower window
 * close it. Closing returns the keyboard to the row it came from.
 */
export function useRowPreview(scope: string, rows: readonly { id: string }[]) {
  const wide = useMediaQuery('(min-width: 96rem)');
  const [open, setOpen] = useState<{ scope: string; id: string }>();
  if (open && (!wide || open.scope !== scope || !rows.some(({ id }) => id === open.id))) setOpen(undefined);
  const { data: previews, failure } = useClientRead({
    read: async () => {
      const { InventoryItemPreview, OrderPreview } = await import('./office-previews');
      return { success: true as const, InventoryItemPreview, OrderPreview };
    },
    deps: [],
    enabled: wide,
    failureMessage: () => 'Die Vorschau konnte nicht geladen werden. Prüfe deine Verbindung.',
  });
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(undefined);
    opener.current?.focus({ preventScroll: true });
  };
  const toggle = (id: string) => {
    if (id === open?.id) return close();
    // Asking for a preview after its code failed to load tries again.
    if (failure) failure.retry();
    setOpen({ scope, id });
  };
  return {
    wide,
    /** The previews themselves, once their code arrived. */
    previews,
    /** Their code could not be loaded. */
    failure,
    /** The button of the open row. */
    opener,
    openId: open?.id,
    toggle,
    close,
  };
}

export type RowPreview = ReturnType<typeof useRowPreview>;

/** The open preview until its code arrives, or what kept it away. */
export function PreviewWaiting({ preview: { failure, close } }: { preview: RowPreview }): ReactElement {
  return (
    <div className="pt-1 pb-6">
      <div className="mb-1 flex justify-end">
        <ClosePreviewButton onClose={close} />
      </div>
      {failure ? <SectionError failure={failure} /> : <Skeleton className="h-7 w-3/4" />}
    </div>
  );
}
