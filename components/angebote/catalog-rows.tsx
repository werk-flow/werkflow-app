import { Fragment, type ComponentType, type ReactNode } from 'react';

import { RowNameButton, type ArchivableRowActions } from '@/components/shared/archivable-row';
import { ListPageRows } from '@/components/shared/list-page';
import { ListEndControl } from '@/components/shared/list-result-frame';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { ListTableFrame, type SkeletonColumn } from '@/components/ui/skeleton-table';
import type { useRowPreview } from '@/components/shared/list-preview';

export type RowPreview<T> = ReturnType<typeof useRowPreview<T>>;

/** The control in a table row that opens the preview by keyboard; plain words where no preview fits. */
export function PreviewOpener<Entry extends { id: string }>({
  entry,
  preview,
  label,
  className,
  children,
}: {
  entry: Entry;
  preview: RowPreview<Entry>;
  /** Names the record, after „Vorschau:“. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const { preview: show, current: shown, opener } = preview;
  if (!show) return <span className={className}>{children}</span>;
  return (
    <PlainButton
      ref={shown === entry ? opener : null}
      aria-label={`Vorschau: ${label}`}
      aria-pressed={shown === entry}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        show(entry.id);
      }}
    >
      {children}
    </PlainButton>
  );
}

/** One catalog record on a phone: the whole row opens it, and its menu has a target of its own. */
export function CatalogPhoneRow({
  entry,
  busy,
  unconfirmed = false,
  onOpen,
  menu,
  children,
}: {
  entry: { id: string; name: string };
  busy: boolean;
  unconfirmed?: boolean;
  onOpen: () => void;
  menu: ReactNode;
  /** What stands under the name. */
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={entry.name} className="flex min-w-0 items-center gap-3">
      <ListRow
        variant="result"
        rowId={entry.id}
        unconfirmed={unconfirmed}
        interactive
        className="min-w-0 flex-1"
        onClick={onOpen}
      >
        <div className="flex">
          <RowNameButton disabled={unconfirmed} name={entry.name} onOpen={onOpen} />
        </div>
        {children}
      </ListRow>
      <ListEndControl>{busy ? <InlinePending active /> : menu}</ListEndControl>
    </div>
  );
}

/** The page's records: flat rows on a phone, a table from the tablet width on. */
export function CatalogRows<Entry extends { id: string }>({
  entries,
  columns,
  phoneRow,
  tableRow,
}: {
  entries: readonly Entry[];
  columns: readonly SkeletonColumn[];
  phoneRow: (entry: Entry) => ReactNode;
  tableRow: (entry: Entry) => ReactNode;
}) {
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <Fragment key={entry.id}>{phoneRow(entry)}</Fragment>
        ))}
      </ListPageRows>
      <ListTableFrame columns={columns}>
        {entries.map((entry) => (
          <Fragment key={entry.id}>{tableRow(entry)}</Fragment>
        ))}
      </ListTableFrame>
    </>
  );
}

// A projected row can be previewed, but the editor needs its confirmed version and line details.
export function editableCatalogActions<Entry extends { id: string }>(
  edit: (entry: Entry) => void,
  onSetArchived: ArchivableRowActions<Entry>['onSetArchived'],
  isBusy: ArchivableRowActions<Entry>['isBusy'],
): ArchivableRowActions<Entry> {
  return {
    onEdit(entry) {
      if (!isBusy(entry.id)) edit(entry);
    },
    onSetArchived,
    isBusy,
  };
}

export type EditableRowProps<Entry> = {
  entry: Entry;
  actions: ArchivableRowActions<Entry>;
  /** The row shows a change the list has not read back yet. */
  unconfirmed: boolean;
};

/** The rows of a catalog whose changes show before the server answers. */
export function EditableCatalogRows<Entry extends { id: string }>({
  entries,
  actions,
  isOptimistic,
  preview,
  columns,
  PhoneRow,
  TableRow,
}: {
  entries: readonly Entry[];
  actions: ArchivableRowActions<Entry>;
  isOptimistic: (id: string) => boolean;
  preview: RowPreview<Entry>;
  columns: readonly SkeletonColumn[];
  PhoneRow: ComponentType<EditableRowProps<Entry>>;
  TableRow: ComponentType<EditableRowProps<Entry> & { preview: RowPreview<Entry> }>;
}) {
  const row = (entry: Entry) => ({ entry, actions, unconfirmed: isOptimistic(entry.id) });
  return (
    <CatalogRows
      entries={entries}
      columns={columns}
      phoneRow={(entry) => <PhoneRow {...row(entry)} />}
      tableRow={(entry) => <TableRow {...row(entry)} preview={preview} />}
    />
  );
}
