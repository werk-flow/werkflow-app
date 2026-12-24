'use client';

import type { ComponentProps, ReactElement } from 'react';
import { Layers, Paperclip } from 'lucide-react';

import type { LinkTab } from '@/components/shared/area-nav';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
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

type Filters = ComponentProps<typeof ListFilters>['filters'];

export const CATEGORY_FILTER = { label: 'Kategorie', icon: Layers, value: 'Alle', fields: () => null };
export const LINK_FILTER = { label: 'Verknüpfung', icon: Paperclip, value: 'Alle', fields: () => null };

type Content = ComponentProps<typeof ListContentFrame<DocumentLibraryView>>;

export type DocumentLibraryTools = {
  links: readonly LinkTab[];
  search: Pick<Extract<NonNullable<Content['search']>, { value: string }>, 'value' | 'onChange' | 'onSubmit'>;
  filters: Filters;
  /** The same filters in the phone's one sheet. */
  sheetFilters: Filters;
};

/** The library's tools above its results. Without `tools` it holds their places while the page loads. */
export function DocumentLibraryFrame({
  tools,
  preview,
  ...content
}: Pick<Content, 'results' | 'jump' | 'notice' | 'pagination' | 'sections' | 'selection'> & {
  tools?: DocumentLibraryTools;
  /** The one file beside the results. Without it they keep the whole width. */
  preview?: ReactElement | undefined;
}): ReactElement {
  const loading = !tools;
  const placeholders = [CATEGORY_FILTER, LINK_FILTER];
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
      phoneFilter={<ListFilterSheet loading={loading} filters={tools?.sheetFilters ?? placeholders} />}
      filters={<ListFilters loading={loading} filters={tools?.filters ?? placeholders} />}
      chips={tools && <ListFilterChips filters={tools.filters} />}
      {...(preview && { detail: preview })}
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
