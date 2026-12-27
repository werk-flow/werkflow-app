import { ImageIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { InlinePending } from '@/components/ui/inline-pending';
import { PlainButton } from '@/components/ui/plain-button';

type PhotoTile = {
  id: string;
  /** The words on the tile. A long one is cut, so `name` holds all of it. */
  label: string;
  /** The accessible name: it contains the label and says what the tile has no room for. */
  name: string;
  /** The photo's viewer still loads. */
  pending: boolean;
  focusKey?: string | undefined;
  /** The `data-focus-key` that takes the viewer's focus when this photo is gone. */
  focusReturn?: string | undefined;
  onOpen: () => void;
};

// Four tiles shrink on a phone and stop at 112 px, including while loading.
export const photoGridProps = {
  className: 'grid gap-2 md:gap-2.5',
  style: { gridTemplateColumns: 'repeat(4, minmax(0, 7rem))', hyphens: 'auto' },
} satisfies React.ComponentProps<'ul'>;

/** Photos as square tiles, four in a row at every width. A press opens the photo. */
export function PhotoGrid({ photos }: { photos: readonly PhotoTile[] }): ReactElement {
  return (
    <ul {...photoGridProps}>
      {photos.map((photo) => (
        <li key={photo.id} className="min-w-0" data-focus-return={photo.focusReturn}>
          <PlainButton
            aria-label={photo.name}
            data-focus-key={photo.focusKey}
            focusAppearance="surface"
            onClick={photo.onOpen}
            className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-muted py-1.5 text-center text-xs hover:bg-hover"
          >
            {photo.pending ? (
              <InlinePending active label="Wird geöffnet" className="size-5" />
            ) : (
              <ImageIcon aria-hidden className="size-5 shrink-0" />
            )}
            {/* The side padding sits here: a cut, centered line sets its „…“ past the text, and the clamp clips at this box. */}
            <span className="line-clamp-2 w-full px-1 wrap-anywhere">{photo.label}</span>
          </PlainButton>
        </li>
      ))}
    </ul>
  );
}
