'use client';

import type { ComponentProps, ReactElement } from 'react';
import { Layers, Paperclip } from 'lucide-react';

import type { LinkTab } from '@/components/shared/area-nav';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import type { DocumentLibraryView } from '@/lib/documents/types';

// The organization switch loads this frame without the live library or its dialogs.

export const DOCUMENT_PRIMARY = { label: 'Hochladen oder Erstellen', docked: true };

export const DOCUMENT_VIEWS = [
  { value: 'folders', label: 'Dokumente' },
  { value: 'work', label: 'Verknüpfungen' },
  { value: 'all', label: 'Alle Dateien' },
] as const satisfies readonly { value: DocumentLibraryView; label: string }[];

/** The links between files and work, and the bin, take no new file. */
export function viewTakesUploads(view: DocumentLibraryView): boolean {
  return view === 'folders' || view === 'all';
}

const VIEWS_LABEL = 'Dokumente anzeigen';

export const CATEGORY_FILTER = { label: 'Kategorie', icon: Layers, value: 'Alle' };
export const LINK_FILTER = { label: 'Verknüpfung', icon: Paperclip, value: 'Alle' };

type Content = ComponentProps<typeof ListContentFrame<DocumentLibraryView>>;

export type DocumentLibraryTools = {
  links: readonly LinkTab[];
  search: Pick<Extract<NonNullable<Content['search']>, { value: string }>, 'value' | 'onChange' | 'onSubmit'>;
  filters: ReactElement;
  phoneFilter: ReactElement;
  chips: ReactElement;
};

/** The library's tools above its results. Without `tools` it holds their places while the page loads. */
export function DocumentLibraryFrame({
  tools,
  ...content
}: Pick<Content, 'results' | 'jump' | 'notice' | 'pagination' | 'sections' | 'selection'> & {
  tools?: DocumentLibraryTools;
}): ReactElement {
  return (
    <ListContentFrame
      tabs={
        tools
          ? { label: VIEWS_LABEL, links: tools.links }
          : { label: VIEWS_LABEL, links: DOCUMENT_VIEWS, loading: true }
      }
      search={{
        label: 'Dokumente suchen',
        placeholder: 'Dokumente suchen…',
        ...(tools?.search ?? { loading: true }),
      }}
      phoneFilter={tools?.phoneFilter ?? <ListFilterSheetSkeleton />}
      filters={tools?.filters ?? <ListFiltersSkeleton filters={[CATEGORY_FILTER, LINK_FILTER]} />}
      chips={tools?.chips}
      {...content}
    />
  );
}

/** A link to one document that is gone or out of reach still opens the library. */
export function DocumentUnavailableNotice(): ReactElement {
  return (
    <p role="status" className="mb-4 rounded-md border bg-panel px-3 py-2 text-sm text-muted-foreground">
      Das verknüpfte Dokument wurde nicht gefunden oder ist nicht mehr verfügbar.
    </p>
  );
}
