'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { ArrowUpRight, Briefcase, ChevronRight } from 'lucide-react';

import { ListResultFrame } from '@/components/shared/list-result-frame';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatFileSize } from '@/lib/documents/format';
import { DOCUMENT_CATEGORY_LABELS, type OrganizationDocument } from '@/lib/documents/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { cn, formatGermanDate } from '@/lib/utils';
import { DocumentArchiveLabel, DocumentOriginLabel } from './document-archive-label';
import { getFileIcon, getFileTypeLabel } from './document-library-file-labels';
import { DocumentPhoneRow } from './document-library-mobile-list';
import { DateSizeAndType, ROW_MENU_REVEAL_CLASS, RowIdentity } from './document-library-table-rows';
import {
  DocumentActionsMenu,
  DocumentContextMenuContent,
  type DocumentActionHandlers,
} from './document-row-actions';
import type { WorkContextRecord } from './document-work-context-records';

// Every row starts with one sign: a chevron where it opens and closes, a glyph where it does not.
const GLYPH_CLASS = 'size-4 shrink-0 text-muted-foreground';

const OPEN_LABELS: Record<WorkContextRecord['kind'], string> = {
  Projekt: 'Zum Projekt',
  Auftrag: 'Zum Auftrag',
  Kunde: 'Zum Kunden',
  Mitarbeiter: 'Zum Mitarbeiter',
};

function countFiles(count: number): string {
  return `${count} ${count === 1 ? 'Datei' : 'Dateien'}`;
}

/** The chevron stands on the edge of the list; its hit area reaches into the gutter. */
export function RecordToggle({
  kind,
  expanded,
  onToggle,
}: {
  kind: WorkContextRecord['kind'];
  expanded: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <Button
      variant="ghost"
      size="icon"
      label={`${kind} ${expanded ? 'zuklappen' : 'aufklappen'}`}
      aria-expanded={expanded}
      className="-ml-3"
      onClick={onToggle}
    >
      <ChevronRight
        className={cn('text-muted-foreground transition-transform duration-200', expanded && 'rotate-90')}
      />
    </Button>
  );
}

function RecordLink({
  kind,
  href,
  ...link
}: { kind: WorkContextRecord['kind'] } & Omit<ComponentProps<typeof Link>, 'children'>): ReactElement {
  return (
    <Button asChild variant="ghost" size="icon" label={OPEN_LABELS[kind]}>
      <Link href={href} {...link}>
        <ArrowUpRight />
      </Link>
    </Button>
  );
}

type RecordRowProps = {
  record: WorkContextRecord;
  /** Null for a job inside a project: it is open whenever the project is. */
  toggle: { expanded: boolean; onToggle: () => void } | null;
};

/** The table row of a project, job, customer or employee. */
export function RecordTableRow({ record, toggle }: RecordRowProps): ReactElement {
  const router = useRouter();
  const { kind, title, number, note, href, fileCount, latestUpdatedAt } = record;
  const cells = (
    <>
      <TableActionsCell>{toggle && <RecordToggle kind={kind} {...toggle} />}</TableActionsCell>
      <TableCell identity>
        <RowIdentity
          icon={!toggle && <Briefcase className={GLYPH_CLASS} />}
          name={title}
          summary={[number, note ?? kind].filter(Boolean).join(' · ')}
          wideSummary={[number, note].filter(Boolean).join(' · ')}
          detail={<p className="lg:hidden">{countFiles(fileCount)}</p>}
        />
      </TableCell>
      <DateSizeAndType
        date={formatGermanDate(latestUpdatedAt, { empty: '–' })}
        size={countFiles(fileCount)}
        type={kind}
      />
      <TableActionsCell>
        {/* A screen holds many records, so a record's page loads ahead on intent only. */}
        {href && (
          <RecordLink
            kind={kind}
            href={href}
            prefetch={false}
            {...rowIntentPrefetch(() => router.prefetch(href))}
          />
        )}
      </TableActionsCell>
    </>
  );
  if (!toggle) return <TableRow>{cells}</TableRow>;
  return (
    <TableRow interactive onClick={toggle.onToggle}>
      {cells}
    </TableRow>
  );
}

/** The phone row of a project, job, customer or employee. */
export function RecordPhoneRow({ record, toggle }: RecordRowProps): ReactElement {
  const { kind, title, number, note, href, fileCount, latestUpdatedAt } = record;
  return (
    <ListResultFrame
      title={<span className="line-clamp-2 min-w-0 flex-1 font-semibold wrap-anywhere">{title}</span>}
      indented={!toggle}
      leading={
        toggle ? (
          <RecordToggle kind={kind} {...toggle} />
        ) : (
          <Briefcase className={GLYPH_CLASS} aria-hidden="true" />
        )
      }
      onToggle={toggle?.onToggle}
      subtitle={[number, note ?? kind].filter(Boolean).join(' · ')}
      meta={[countFiles(fileCount), latestUpdatedAt && formatGermanDate(latestUpdatedAt)]
        .filter(Boolean)
        .join(' · ')}
      actions={href && <RecordLink kind={kind} href={href} />}
    />
  );
}

type FileRowProps = {
  document: OrganizationDocument;
  /** The file belongs to a job inside a project, one step below the project's own files. */
  inProjectJob: boolean;
  isPending: boolean;
  handlers: DocumentActionHandlers;
};

/** The table row of one file under its record: the library's file row, without selection. */
export function FileTableRow({ document, inProjectJob, isPending, handlers }: FileRowProps): ReactElement {
  const type = getFileTypeLabel(document);
  const category = DOCUMENT_CATEGORY_LABELS[document.category];
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        {/* The context menu writes its own state on the row, which would paint it as the open record. */}
        <TableRow interactive className="group" data-state={undefined} onClick={handlers.onOpen}>
          <TableCell />
          <TableCell identity>
            <div className={cn(inProjectJob && 'pl-6')}>
              <RowIdentity
                icon={createElement(getFileIcon(document), { className: GLYPH_CLASS })}
                name={document.displayName}
                summary={`${category} · ${type}`}
                wideSummary={category}
                detail={
                  <>
                    <DocumentOriginLabel origin={document.origin} />
                    <DocumentArchiveLabel archive={document.archive} />
                  </>
                }
                isItemPending={isPending}
                onOpen={handlers.onOpen}
              />
            </div>
          </TableCell>
          <DateSizeAndType
            date={formatGermanDate(document.updatedAt)}
            size={formatFileSize(document.sizeBytes)}
            type={type}
          />
          <TableActionsCell
            className={isPending ? undefined : cn(ROW_MENU_REVEAL_CLASS, 'has-aria-expanded:opacity-100')}
          >
            <DocumentActionsMenu
              document={document}
              isTrashView={false}
              disabled={isPending}
              handlers={handlers}
            />
          </TableActionsCell>
        </TableRow>
      </ContextMenuTrigger>
      <DocumentContextMenuContent document={document} isTrashView={false} handlers={handlers} />
    </ContextMenu>
  );
}

/** The phone row of one file under its record: the library's file row, without selection. */
export function FilePhoneRow({ document, inProjectJob, isPending, handlers }: FileRowProps): ReactNode {
  return (
    <DocumentPhoneRow
      document={document}
      indented
      leading={
        <div className={cn('shrink-0', inProjectJob && 'pl-4')}>
          {createElement(getFileIcon(document), { className: GLYPH_CLASS, 'aria-hidden': true })}
        </div>
      }
      isBusy={isPending}
      isTrashView={false}
      handlers={handlers}
    />
  );
}
