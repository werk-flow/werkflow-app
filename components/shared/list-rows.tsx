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
  pending?: boolean;
  selected?: boolean;
  link?: Omit<ComponentProps<typeof Link>, 'children'>;
  /** Further information and controls outside the link. */
  children?: ReactNode;
};

/** A disclosure, the record and its actions have independent hit areas. */
export function ListResultRow({
  title,
  status,
  subtitle,
  meta,
  leading,
  actions,
  indented,
  pending,
  selected,
  link,
  children,
}: Row) {
  const summary = (
    <>
      <div className="flex items-center gap-3">
        <span className={cn('min-w-0 flex-1 font-semibold', link ? 'truncate' : 'wrap-anywhere')}>
          {title}
        </span>
        {status}
      </div>
      {subtitle && <div className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</div>}
      {meta && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">{meta}</div>
      )}
    </>
  );
  return (
    <div {...unconfirmedMarker(pending)} className={cn(indented && 'pl-4', selected && 'bg-accent')}>
      <div className="flex min-w-0 items-center gap-3">
        {leading}
        <ListRow
          variant="result"
          className="min-w-0 flex-1"
          interactive={Boolean(link)}
          asChild={Boolean(link)}
        >
          {link ? <Link {...link}>{summary}</Link> : summary}
        </ListRow>
        {(pending || actions) && (
          <div className="flex min-w-11 shrink-0 items-center justify-center">
            {pending ? <InlinePending active /> : actions}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

export function ListRowSkeleton({ interactive = true }: { interactive?: boolean }) {
  return (
    <ListRow variant="result" skeleton interactive={interactive}>
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="size-5.5 w-24" />
      </div>
      <Skeleton className="mt-0.5 h-4 w-2/3" />
      <Skeleton className="mt-0.5 h-4 w-1/2" />
    </ListRow>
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
