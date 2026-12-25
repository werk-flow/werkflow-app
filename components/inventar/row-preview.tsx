'use client';

import { Eye, X } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { RowPreview } from './use-row-preview';

// The ways in a row to its preview, and the way out of it.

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
