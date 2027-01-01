import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

type Row = {
  title: ReactNode;
  status?: ReactNode;
  subtitle?: string;
  meta?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  indented?: boolean;
  loading?: boolean;
  pending?: boolean;
  selected?: boolean;
  link?: Omit<ComponentProps<typeof Link>, 'children'>;
  /** A row without a link opens and closes what stands below it; its disclosure does the same. */
  onToggle?: (() => void) | undefined;
  /** An action or its placeholder below the summary, before the divider. */
  below?: ReactNode;
  /** Further information and controls outside the link. */
  children?: ReactNode;
};

/** Extend the hit area into the gutter while keeping the icon on the content edge. */
export function ListEndControl({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 shrink-0 px-0.5 pl-4">
      <div className="flex min-w-11 items-center justify-center">{children}</div>
    </div>
  );
}

function ResultSummary({
  title,
  status,
  subtitle,
  meta,
  loading,
}: Pick<Row, 'title' | 'status' | 'meta' | 'loading'> & { subtitle: string | undefined }) {
  return (
    <>
      <div className="flex items-center gap-3">
        {loading ? (
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : (
          title
        )}
        {loading && status ? (
          <Skeleton>
            <div className="invisible flex">{status}</div>
          </Skeleton>
        ) : (
          status
        )}
      </div>
      {subtitle &&
        (loading ? (
          <div className="mt-0.5 py-0.5">
            <Skeleton className="h-3 w-2/3" />
          </div>
        ) : (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</div>
        ))}
      {meta && (
        <div className="relative mt-0.5">
          <div
            className={cn(
              'flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground',
              loading && 'invisible',
            )}
          >
            {meta}
          </div>
          {loading && <Skeleton className="absolute top-1/2 left-0 h-3 w-1/2 -translate-y-1/2" />}
        </div>
      )}
    </>
  );
}

/** A disclosure, the record and its actions have independent hit areas. */
export function ListResultFrame({
  title,
  status,
  subtitle,
  meta,
  leading,
  actions,
  indented,
  loading = false,
  pending,
  selected,
  link,
  onToggle,
  below,
  children,
}: Row) {
  const summary = (
    <ResultSummary title={title} status={status} subtitle={subtitle} meta={meta} loading={loading} />
  );
  const interactive = Boolean(link || onToggle);
  return (
    <div {...unconfirmedMarker(pending)} className={cn(selected && '-mx-4 bg-accent px-4 sm:-mx-6 sm:px-6')}>
      <div className={cn(indented && 'pl-4')}>
        {/* The pointed line fills like the selected row, its menu included: out to the page's edges
            and back in, past the indent too, so its parts keep their place. */}
        <div
          className={cn(
            'flex min-w-0 items-center gap-3',
            interactive && '-mx-4 px-4 sm:-mx-6 sm:px-6',
            interactive && indented && '-ml-8 pl-8 sm:-ml-10 sm:pl-10',
            interactive && !selected && 'transition-colors hover:bg-hover',
          )}
        >
          {loading && leading ? <div className="invisible">{leading}</div> : leading}
          <ListRow
            variant="result"
            className={cn('min-w-0 flex-1', below && 'pb-2', selected && 'hover:bg-transparent')}
            interactive={interactive}
            onClick={onToggle}
            skeleton={loading}
            asChild={Boolean(link && !loading)}
          >
            {link && !loading ? <Link {...link}>{summary}</Link> : summary}
          </ListRow>
          {(pending || actions) && (
            <ListEndControl>{loading ? <Skeleton className="size-4" /> : actions}</ListEndControl>
          )}
        </div>
        {below && <div className="pb-3">{below}</div>}
        {!loading && children}
      </div>
    </div>
  );
}

export function ListResultSkeleton(props: Omit<Row, 'title' | 'loading' | 'pending' | 'children'>) {
  return <ListResultFrame {...props} title={null} loading />;
}

export function ListPreviewSkeleton() {
  return (
    <div className="grid gap-1.5 pt-1 pb-6">
      <Skeleton className="mb-1 h-9 w-full" />
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-5 w-1/2" />
    </div>
  );
}
