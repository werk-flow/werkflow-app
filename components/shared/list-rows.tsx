import Link from 'next/link';
import { ArrowUpRight, ChevronRight, X } from 'lucide-react';
import { SubpageHeader } from '@/components/shared/subpage-header';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { KindIcon, type KindName } from '@/components/ui/kind-icon';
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
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : (
          <span className={cn('min-w-0 flex-1 font-semibold', link ? 'truncate' : 'wrap-anywhere')}>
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
          <Skeleton className="mt-0.5 h-4 w-2/3" />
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
          {loading && <Skeleton className="absolute top-1/2 left-0 h-4 w-1/2 -translate-y-1/2" />}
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

type Summary = {
  title: string;
  meta?: string;
  link?: Row['link'];
};
type DatedRow = Summary & { kind: 'dated'; date: string | null; time?: string; status: ReactNode };
type FileRow = Summary & {
  kind: 'file';
  icon: KindName;
  status?: ReactNode;
  actions?: ReactNode;
};
type RecordItem =
  | DatedRow
  | FileRow
  | { kind: 'quantity'; title: string; quantity: string; status: ReactNode }
  | { kind: 'history'; date: string; children: ReactNode };

/** A placeholder bar inside its text line, so the row keeps the height of its words. */
function LoadingBar({ second, className }: { second?: boolean; className: string }) {
  return (
    <div className={second ? 'h-4 flex-1' : 'flex h-5 w-full items-center'}>
      <Skeleton className={className} style={second ? { position: 'relative', top: 1 } : undefined} />
    </div>
  );
}

function RecordSummary({ item, loading }: { item: DatedRow | FileRow; loading: boolean }) {
  const state = item.kind === 'file' && item.status;
  return (
    <div className="min-w-0 flex-1">
      <div
        // Let file titles shrink by one type step in the narrow facts column.
        style={
          item.kind === 'file' ? { fontSize: 'clamp(var(--text-action), 5cqi, var(--text-sm))' } : undefined
        }
        className={cn('text-sm font-semibold leading-5', item.link ? 'truncate' : 'wrap-anywhere')}
      >
        {loading ? <LoadingBar className="h-3.5 w-2/3" /> : item.title}
      </div>
      {(state || item.meta) && (
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {state && <RowState loading={loading}>{state}</RowState>}
          {loading ? (
            <LoadingBar second className="h-3 w-1/2" />
          ) : (
            <span className={item.link ? 'truncate' : 'wrap-anywhere'}>{item.meta}</span>
          )}
        </div>
      )}
    </div>
  );
}

function RowState({ loading, children }: { loading: boolean; children: ReactNode }) {
  return loading ? (
    <Skeleton>
      <div className="invisible flex">{children}</div>
    </Skeleton>
  ) : (
    children
  );
}

/** The date stays beside the work even when its state moves to a second line. */
function DatedSummary({ item, loading }: { item: DatedRow; loading: boolean }) {
  return (
    <>
      <div
        className="flex-1 text-action tabular-nums wrap-anywhere sm:flex-none"
        style={{ minWidth: 96, width: 110 }}
      >
        {loading ? (
          <LoadingBar className="h-3.5 w-3/4" />
        ) : (
          <div className={item.date ? undefined : 'text-muted-foreground'}>{item.date ?? 'Noch offen'}</div>
        )}
        {item.time && (
          <div className="mt-0.5 leading-4">
            {loading ? <LoadingBar second className="h-3 w-2/3" /> : item.time}
          </div>
        )}
      </div>
      <div className="flex w-full min-w-0 flex-col items-start gap-1 sm:flex-1 sm:flex-row sm:items-center sm:gap-4">
        <div className="w-full min-w-0 sm:flex-1">
          <RecordSummary item={item} loading={loading} />
        </div>
        <RowState loading={loading}>{item.status}</RowState>
      </div>
    </>
  );
}

/** Quantity and state share the second line in a narrow side column, even on a wide screen. */
function QuantitySummary({
  item,
  loading,
}: {
  item: Extract<RecordItem, { kind: 'quantity' }>;
  loading: boolean;
}) {
  return (
    <div className="flex flex-col gap-x-4 gap-y-0.5 @xl:flex-row">
      <div className="min-w-0 flex-1 text-sm wrap-anywhere">
        {loading ? <LoadingBar className="h-3.5 w-2/3" /> : item.title}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div
          className="flex min-w-0 flex-col justify-end text-action tabular-nums text-muted-foreground wrap-anywhere @xl:flex-row"
          style={{ width: 56 }}
        >
          {loading ? <LoadingBar className="h-3 w-full" /> : item.quantity}
        </div>
        <div className="flex min-w-0 flex-col items-end wrap-anywhere @xl:flex-row" style={{ width: 204 }}>
          <RowState loading={loading}>{item.status}</RowState>
        </div>
      </div>
    </div>
  );
}

/** Compose in a divide-y list. A file's menu is a sibling of its link, never inside it. */
export function RecordRow({ loading = false, ...item }: RecordItem & { loading?: boolean }) {
  if (item.kind === 'history')
    return (
      <ListRow
        variant="record"
        skeleton={loading}
        className="grid gap-4 text-action wrap-anywhere"
        style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}
      >
        {loading ? (
          <LoadingBar className="h-3 w-2/3" />
        ) : (
          <div className="tabular-nums text-muted-foreground">{item.date}</div>
        )}
        {loading ? <LoadingBar className="h-3 w-3/4" /> : <div>{item.children}</div>}
      </ListRow>
    );
  if (item.kind === 'quantity')
    return (
      <ListRow
        variant="record"
        skeleton={loading}
        className="@container flex min-h-13 flex-col justify-center"
      >
        <QuantitySummary item={item} loading={loading} />
      </ListRow>
    );

  const content =
    item.kind === 'dated' ? (
      <DatedSummary item={item} loading={loading} />
    ) : (
      <>
        {loading ? <Skeleton className="size-8 shrink-0 rounded-full" /> : <KindIcon kind={item.icon} />}
        <RecordSummary item={item} loading={loading} />
        {item.link && (
          <ChevronRight
            aria-hidden
            className={cn('shrink-0 text-muted-foreground', loading && 'invisible')}
          />
        )}
      </>
    );
  const link = !loading && item.link;
  return (
    <div className="@container flex min-w-0 items-center gap-3">
      <ListRow
        variant="record"
        interactive={!!link}
        skeleton={loading}
        asChild={!!link}
        className={cn(
          'flex min-h-13 min-w-0 flex-1',
          item.kind === 'dated'
            ? 'items-start gap-1.5 sm:items-center sm:gap-4'
            : 'items-center gap-3 [&>svg]:size-5 md:[&>svg]:size-4.5',
        )}
      >
        {link ? (
          <Link title={[item.title, item.meta].filter(Boolean).join(' · ')} {...link}>
            {content}
          </Link>
        ) : (
          content
        )}
      </ListRow>
      {item.kind === 'file' && item.actions && (
        <div className="flex min-w-11 shrink-0 justify-center">
          {loading ? <Skeleton className="size-4" /> : item.actions}
        </div>
      )}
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
