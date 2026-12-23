import Link from 'next/link';
import { ArrowUpRight, X } from 'lucide-react';
import { SubpageHeader } from '@/components/shared/subpage-header';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

type Row = {
  title: string;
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

const subtitleSkeleton = (
  <div className="mt-0.5 py-0.5">
    <Skeleton className="h-3 w-2/3" />
  </div>
);

/** A disclosure, the record and its actions have independent hit areas. */
export function ListResultRow({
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
  children,
}: Row) {
  const summary = (
    <>
      <div className="flex items-center gap-3">
        {loading ? (
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-2/3" />
          </div>
        ) : (
          <span className={cn('min-w-0 flex-1 text-sm font-semibold', link ? 'truncate' : 'wrap-anywhere')}>
            {title}
          </span>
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
          subtitleSkeleton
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
  return (
    <div {...unconfirmedMarker(pending)} className={cn(selected && '-mx-4 bg-accent px-4 sm:-mx-6 sm:px-6')}>
      <div className={cn(indented && 'pl-4')}>
        <div className="flex min-w-0 items-center gap-3">
          {loading && leading ? <div className="invisible">{leading}</div> : leading}
          <ListRow
            variant="result"
            className="min-w-0 flex-1"
            interactive={Boolean(link)}
            skeleton={loading}
            asChild={Boolean(link && !loading)}
          >
            {link && !loading ? <Link {...link}>{summary}</Link> : summary}
          </ListRow>
          {(pending || actions) && (
            <ListEndControl>
              {loading ? <Skeleton className="size-4" /> : pending ? <InlinePending active /> : actions}
            </ListEndControl>
          )}
        </div>
        {!loading && children}
      </div>
    </div>
  );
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

export function ListPreview({
  number,
  title,
  href,
  meta,
  facts,
  onClose,
  children,
}: {
  number?: string;
  title: string;
  href: string;
  meta?: ReactNode;
  facts?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 pt-1 pb-6">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="min-w-0 flex-1 text-action tabular-nums text-muted-foreground wrap-anywhere">
          {number}
        </span>
        <Button variant="outline" size="sm" asChild>
          <Link href={href}>
            <ArrowUpRight />
            Öffnen
          </Link>
        </Button>
        <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={onClose}>
          <X />
        </Button>
      </div>
      <SubpageHeader title={title} className="wrap-anywhere" />
      {meta && (
        <div className="mt-0.5 mb-1 flex flex-wrap items-center gap-2.5 text-action text-muted-foreground">
          {meta}
        </div>
      )}
      {facts}
      <div className="mt-3 pt-1.5 grid gap-6">{children}</div>
    </div>
  );
}
