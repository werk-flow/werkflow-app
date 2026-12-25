'use client';

import { Eye, X } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

// The preview beside a list of `/inventar` on a wide screen. It shows what the row was read with, so it opens
// without a request, and it is closed until somebody asks for it: the table then has the whole width.

/** The column of the button that opens a row's preview, where the preview has room. */
export const PREVIEW_COLUMN_CLASS = 'max-2xl:hidden';
export const PREVIEW_COLUMN: SkeletonColumn = {
  id: 'preview',
  header: hiddenHeader('Vorschau'),
  action: true,
  className: PREVIEW_COLUMN_CLASS,
  skeleton: null,
};

/**
 * Which row's preview is open. Another tab, page or company, a row that left the list and a narrower window
 * close it. Closing returns the keyboard to the row it came from.
 */
export function useRowPreview(scope: string, rows: readonly { id: string }[]) {
  const wide = useMediaQuery('(min-width: 96rem)');
  const [open, setOpen] = useState<{ scope: string; id: string }>();
  if (open && (!wide || open.scope !== scope || !rows.some(({ id }) => id === open.id))) setOpen(undefined);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(undefined);
    opener.current?.focus({ preventScroll: true });
  };
  return {
    wide,
    /** The button of the open row. */
    opener,
    openId: open?.id,
    toggle: (id: string) => (id === open?.id ? close() : setOpen({ scope, id })),
    close,
  };
}

export type RowPreview = ReturnType<typeof useRowPreview>;

type TriggerProps = { id: string; name: string; preview: RowPreview };

const triggerProps = (id: string, { openId, opener, toggle }: RowPreview) => ({
  type: 'button' as const,
  ref: openId === id ? opener : undefined,
  'aria-expanded': openId === id,
  onClick: () => toggle(id),
});

/** The way to the preview in a row whose title already leads to a page. */
export function PreviewButton({ id, name, preview }: TriggerProps): ReactElement {
  return (
    <Button {...triggerProps(id, preview)} variant="ghost" size="icon" label={`Vorschau von ${name}`}>
      <Eye />
    </Button>
  );
}

/** A title without a page of its own: where the preview has room it opens that. */
export function PreviewRowTitle({ id, name, preview }: TriggerProps): ReactElement {
  const words = 'text-sm font-semibold wrap-anywhere leading-tight';
  if (!preview.wide) return <p className={words}>{name}</p>;
  return (
    <Button
      {...triggerProps(id, preview)}
      variant="ghost"
      className={cn(words, 'h-auto shrink justify-start p-0 text-left whitespace-normal md:h-auto')}
    >
      {name}
    </Button>
  );
}

export function ClosePreviewButton({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <Button type="button" variant="ghost" size="icon" label="Vorschau schließen" onClick={onClose}>
      <X />
    </Button>
  );
}
