'use client';

import dynamic from 'next/dynamic';
import { useCallback, useRef, useState, type Ref } from 'react';

import { useKeptRow } from '@/components/shared/list-preview';
import { ListPreviewSkeleton } from '@/components/shared/list-rows';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { CustomerListItem } from '@/lib/clients/list-page';
import type { SeenPreviews } from './customer-preview';

// Only a wide screen shows the preview, so its work rows and contact check stay out of the list's code.
const CustomerPreview = dynamic(() => import('./customer-preview').then((loaded) => loaded.CustomerPreview), {
  ssr: false,
  loading: () => <ListPreviewSkeleton />,
});

/** What a row needs to open the preview; absent on a screen without one. */
export type RowPreview = {
  currentId: string | undefined;
  open: (clientId: string) => void;
  /** The current row's preview button, which takes the focus back when the preview closes. */
  opener: Ref<HTMLButtonElement>;
};

const previewRowId = (row: CustomerListItem) => row.id;

/** The customer beside the list: the first row, until another is chosen. Closing it lasts for this `scope`. */
export function useCustomerPreview(clients: readonly CustomerListItem[] | null, scope: string) {
  // `ListContentFrame` shows its detail from the 2xl breakpoint; the server draws it for CSS to hide.
  const wide = useMediaQuery('(min-width: 96rem)');
  const narrow = useMediaQuery('(width < 96rem)');
  const { current, choose } = useKeptRow(clients ?? [], previewRowId, scope);
  const [closedScope, setClosedScope] = useState<string>();
  const opener = useRef<HTMLButtonElement>(null);
  // Kept here, so it outlasts a closed preview.
  const [seen] = useState<SeenPreviews>(() => new Map());
  const open = useCallback(
    (id: string) => {
      setClosedScope(undefined);
      choose(id);
    },
    [choose],
  );
  const client = closedScope === scope || narrow ? undefined : current;
  const rows: RowPreview | undefined = wide ? { currentId: client?.id, open, opener } : undefined;
  const close = () => {
    opener.current?.focus();
    setClosedScope(scope);
  };
  // Its place holds the placeholder until the screen is known to be wide.
  const detail = client && (
    <>{wide ? <CustomerPreview client={client} seen={seen} onClose={close} /> : <ListPreviewSkeleton />}</>
  );
  return { rows, detail };
}
