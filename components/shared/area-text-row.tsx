import type { ReactNode } from 'react';
import { PageHeader, type PageBreadcrumb } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

/** An area's text and history share the list layout without loading search or list actions. */
export function AreaTextPage({
  title,
  back,
  summary,
  nav,
  children,
}: {
  title: string;
  back: PageBreadcrumb;
  summary: ReactNode;
  nav: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageShell pattern="list-page">
      <PageHeader pattern="list-page" title={title} breadcrumbs={[back]} nav={nav} subtitle={summary} />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}

/** A divided text row. A short status shares the heading, decisions follow the full text. */
export function AreaTextRow({
  meta,
  status,
  children,
  actions,
  error,
  loading = false,
}: {
  meta: ReactNode;
  status?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  error?: string | null;
  loading?: boolean;
}) {
  return (
    <ListRow
      variant="result"
      className="min-h-13 space-y-0.5 wrap-anywhere md:px-3 md:py-3"
      skeleton={loading}
      asChild
    >
      <li>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm text-muted-foreground">
          {meta}
          {status}
        </div>
        <div className="space-y-0.5 text-sm whitespace-pre-wrap">{children}</div>
        <ErrorText>{error}</ErrorText>
        {actions && <div className="flex flex-wrap justify-end gap-2 pt-2">{actions}</div>}
      </li>
    </ListRow>
  );
}

/** One hidden line per row, set in the control's type, with its vertical inset and edge. */
export function AreaTextSkeleton({ rows }: { rows: number }) {
  return (
    <Skeleton className="border py-2 text-base leading-snug md:text-action">
      <span className="invisible whitespace-pre">{Array(rows).fill('Text').join('\n')}</span>
    </Skeleton>
  );
}
