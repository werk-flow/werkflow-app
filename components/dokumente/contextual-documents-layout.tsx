import { useId, type HTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { FileText, LinkIcon, MoreHorizontal, Upload } from 'lucide-react';

import { BUTTON_TEXT_CLASS } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { SectionTitle } from '@/components/shared/section-title';

export const CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD = true;

export const CONTEXTUAL_DOCUMENT_LIST_CLASS = 'min-w-0 overflow-hidden rounded-md border';

type ContextualDocumentsFrameProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  title: string;
  description: string;
  actions?: ReactNode;
};

/** Shared responsive shell for resolved documents and their loading state. */
export function ContextualDocumentsFrame({
  title,
  description,
  actions,
  children,
  className,
  ...props
}: ContextualDocumentsFrameProps): ReactElement {
  const titleId = useId();
  return (
    <div
      data-slot="contextual-documents-frame"
      className={cn('min-w-0 rounded-lg border bg-card p-4 transition-colors sm:p-5', className)}
      // Before the spread: the skeleton's role="status" wins, and its own
      // aria-label must not lose to the title (aria-labelledby takes precedence).
      role="region"
      aria-labelledby={props['aria-label'] ? undefined : titleId}
      {...props}
    >
      <div
        data-slot="contextual-documents-header"
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
      >
        <div className="min-w-0">
          <SectionTitle id={titleId} icon={<FileText className="size-4" />}>
            {title}
          </SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        {actions && (
          <div data-slot="contextual-documents-actions" className="flex shrink-0 flex-wrap gap-2">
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
}: {
  children: ReactNode;
  indented?: boolean;
  skeleton?: boolean;
  /** Stable identity for tests and row-scoped lookups; never styled. */
  rowId?: string | undefined;
}): ReactElement {
  return (
    <ListRow
      variant="plain"
      skeleton={skeleton}
      rowId={rowId}
      className={cn('flex min-w-0 items-center justify-between gap-3 px-3 py-2.5', indented && 'pl-8')}
    >
      {children}
    </ListRow>
  );
}

/**
 * The placeholder of a small toolbar button in `ContextualDocumentsToolbar`.
 * Its hidden icon and label give it the button's width in the reader's own
 * font metrics, so the toolbar keeps its place when the buttons arrive. A
 * fixed width matched only one platform's text rendering.
 */
function ToolbarButtonPlaceholder({
  icon,
  label,
  outlined,
  className,
}: {
  icon: ReactElement;
  label: string;
  /** The outline button's 1 px border. */
  outlined: boolean;
  className?: string | undefined;
}): ReactElement {
  return (
    <Skeleton
      className={cn(
        BUTTON_TEXT_CLASS,
        'inline-flex h-8 items-center gap-1.5 whitespace-nowrap px-2.5 [&>*]:invisible [&_svg]:size-4',
        outlined && 'border border-transparent',
        className,
      )}
    >
      {icon}
      <span>{label}</span>
    </Skeleton>
  );
}

export function ContextualDocumentsSkeleton({
  title = 'Dokumente & Bilder',
  description,
  canUpload = false,
  canAttach = false,
  emphasizeUpload = CONTEXTUAL_DOCUMENTS_EMPHASIZE_UPLOAD,
}: {
  title?: string;
  description: string;
  canUpload?: boolean;
  canAttach?: boolean;
  emphasizeUpload?: boolean;
}): ReactElement {
  return (
    <ContextualDocumentsFrame
      title={title}
      description={description}
      role="status"
      aria-label="Dokumente werden geladen"
      aria-busy="true"
      actions={
        canUpload ? (
          <>
            {canAttach && <ToolbarButtonPlaceholder icon={<LinkIcon />} label="Verknüpfen" outlined />}
            <ToolbarButtonPlaceholder
              icon={<Upload />}
              label="Hochladen"
              outlined={!emphasizeUpload}
              className={emphasizeUpload ? undefined : 'h-11'}
            />
          </>
        ) : undefined
      }
    >
      <span className="sr-only">Dokumente werden geladen.</span>
      <div className={CONTEXTUAL_DOCUMENT_LIST_CLASS}>
        {Array.from({ length: 2 }, (_, index) => (
          <ContextualDocumentRowFrame key={index} skeleton>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className="h-5 w-2/3" />
              </div>
              <Skeleton className="ml-6 mt-0.5 h-4 w-1/2" />
            </div>
            <ButtonSkeleton variant="ghost" size="icon" className="shrink-0">
              <MoreHorizontal />
            </ButtonSkeleton>
          </ContextualDocumentRowFrame>
        ))}
      </div>
    </ContextualDocumentsFrame>
  );
}
