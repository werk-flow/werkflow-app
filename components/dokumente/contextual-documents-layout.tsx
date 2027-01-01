import { useId, type HTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { FileText, LinkIcon, Upload } from 'lucide-react';

import { ListRow } from '@/components/ui/list-row';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { sectionTitleProps } from '@/components/shared/section-title';

export const CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD = true;

export const CONTEXTUAL_DOCUMENT_LIST_CLASS = 'min-w-0 divide-y';

/** The card around the files of a record, whether they are one list or photos and documents apart. */
export const CONTEXTUAL_DOCUMENTS_FRAME_CLASS =
  'min-w-0 rounded-lg border bg-card p-4 transition-colors sm:p-5';

type ContextualDocumentsFrameProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  title: string;
  count?: number;
  description?: string | undefined;
  actions?: ReactNode;
  /** One group of a record among others: no card, and the heading of its neighbours. */
  bare?: boolean;
};

/** Shared responsive shell for resolved documents and their loading state. */
export function ContextualDocumentsFrame({
  title,
  count,
  description,
  actions,
  bare = false,
  children,
  className,
  ...props
}: ContextualDocumentsFrameProps): ReactElement {
  const titleId = useId();
  // It takes the focus of the last file's dialog when that file is gone.
  const focus = { id: titleId, tabIndex: -1, 'data-focus-key': titleId };
  return (
    <div
      data-slot="contextual-documents-frame"
      className={cn(
        bare ? 'min-w-0 rounded-lg transition-colors' : CONTEXTUAL_DOCUMENTS_FRAME_CLASS,
        className,
      )}
      // Before the spread: the skeleton's role="status" wins, and its own
      // aria-label must not lose to the title (aria-labelledby takes precedence).
      role="region"
      aria-labelledby={props['aria-label'] ? undefined : titleId}
      data-focus-return={titleId}
      {...props}
    >
      <div
        data-slot="contextual-documents-header"
        // A record's narrow column sets its headings by this name.
        data-pattern-region={bare ? 'heading' : undefined}
        // Wraps by the frame's own width: it also stands in a narrow record column on a wide screen.
        className={cn('flex flex-wrap items-start', bare ? 'mb-2 gap-x-3 gap-y-2' : 'mb-4 gap-3')}
      >
        <div className="min-w-0 flex-1 basis-64">
          {bare ? (
            <div className="flex items-center gap-2.5">
              <h2 {...focus} {...sectionTitleProps('focus-control text-foreground')}>
                {title}
              </h2>
              {count !== undefined && (
                <span className="text-action tabular-nums text-muted-foreground">{count}</span>
              )}
            </div>
          ) : (
            <h3 {...focus} {...sectionTitleProps('focus-control')}>
              <FileText className="size-4" />
              {title}
            </h3>
          )}
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions && (
          <div data-slot="contextual-documents-actions" className="flex flex-wrap gap-2">
            {actions}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** The row has separate open/menu controls; its surrounding box is inert. */
export function ContextualDocumentRowFrame({
  children,
  indented = false,
  skeleton = false,
  rowId,
  focusReturn,
}: {
  children: ReactNode;
  indented?: boolean;
  skeleton?: boolean;
  /** Stable identity for tests and row-scoped lookups; never styled. */
  rowId?: string | undefined;
  /** The `data-focus-key` that takes the focus of this row's dialogs when the row is gone. */
  focusReturn?: string | undefined;
}): ReactElement {
  return (
    <ListRow
      variant="plain"
      skeleton={skeleton}
      rowId={rowId}
      data-focus-return={focusReturn}
      className={cn('flex min-h-14 min-w-0 items-center gap-3 px-0 py-2', indented && 'pr-3 pl-8')}
    >
      {children}
    </ListRow>
  );
}

export function ContextualDocumentsSkeleton({
  title = 'Dokumente & Bilder',
  description,
  canUpload = false,
  canAttach = false,
  placeholder,
  emphasizeUpload = CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD,
  bare = false,
}: {
  title?: string;
  description?: string;
  canUpload?: boolean;
  canAttach?: boolean;
  /** Use a compact placeholder where the usual first view has no files. */
  placeholder?: ReactElement;
  emphasizeUpload?: boolean;
  bare?: boolean;
}): ReactElement {
  return (
    <ContextualDocumentsFrame
      title={title}
      description={description}
      bare={bare}
      role="status"
      aria-label="Dokumente werden geladen"
      aria-busy="true"
      actions={
        canUpload ? (
          <>
            {/* The toolbar's own buttons, unseen, so the toolbar keeps its place when they arrive. */}
            {canAttach && (
              <ButtonSkeleton size="sm" variant="outline">
                <LinkIcon className="size-4" />
                Verknüpfen
              </ButtonSkeleton>
            )}
            <ButtonSkeleton size="sm" variant={emphasizeUpload ? 'default' : 'outline'}>
              <Upload className="size-4" />
              Hochladen
            </ButtonSkeleton>
          </>
        ) : undefined
      }
    >
      <span className="sr-only">Dokumente werden geladen.</span>
      {placeholder ?? (
        <div className={CONTEXTUAL_DOCUMENT_LIST_CLASS}>
          {Array.from({ length: 2 }, (_, index) => (
            <ContextualDocumentRowFrame key={index} skeleton>
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="mt-0.5 h-4 w-1/2" />
              </div>
              <IconButtonSkeleton />
            </ContextualDocumentRowFrame>
          ))}
        </div>
      )}
    </ContextualDocumentsFrame>
  );
}
