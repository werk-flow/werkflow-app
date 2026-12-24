import Link from 'next/link';
import { ArrowUpRight, X, type LucideIcon } from 'lucide-react';
import { PreviewTitle } from '@/components/shared/section-title';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { ListResultFrame } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function ListResultRow({ title, actions, ...row }: ComponentProps<typeof ListResultFrame>) {
  const { link, pending } = row;
  return (
    <ListResultFrame
      {...row}
      title={
        <span className={cn('min-w-0 flex-1 font-semibold', link ? 'truncate' : 'wrap-anywhere')}>
          {title}
        </span>
      }
      actions={pending ? <InlinePending active /> : actions}
    />
  );
}

type PreviewRowProps =
  | { loading: true }
  | {
      loading?: false;
      icon: ReactNode;
      kind: string;
      age?: string;
      title: string;
      description: ReactNode;
      link: Omit<ComponentProps<typeof Link>, 'children' | 'onFocus' | 'onMouseMove' | 'onMouseLeave'>;
      selected: boolean;
      onPreview: () => void;
      onHover: (link: HTMLAnchorElement) => void;
      onLeave: () => void;
    };

/** Focus or hover previews a result. Enter and a tap still open the link directly. */
export function ListPreviewRow(props: PreviewRowProps) {
  const selected = !props.loading && props.selected;
  const secondary = selected ? 'text-foreground' : 'text-muted-foreground';
  const lines = (
    <>
      <div className="mt-0.5 shrink-0">
        {props.loading ? <Skeleton className="size-8 rounded-full" /> : props.icon}
      </div>
      <div className="grid min-w-0 flex-1 gap-px pt-0.5 text-xs md:pt-0">
        {props.loading ? (
          <>
            <Skeleton className="my-1 h-2 w-1/3" />
            <Skeleton className="my-1 h-3 w-2/3" />
            <Skeleton className="my-1 h-2 w-1/2" />
          </>
        ) : (
          <>
            <div className={cn('flex justify-between gap-2', secondary)}>
              <span className="truncate">{props.kind}</span>
              <span className="shrink-0 whitespace-nowrap">{props.age}</span>
            </div>
            <div className="truncate text-sm font-semibold">{props.title}</div>
            <div className={cn('truncate', secondary)}>{props.description}</div>
          </>
        )}
      </div>
    </>
  );
  return (
    <ListRow
      variant="plain"
      interactive={!selected}
      skeleton={Boolean(props.loading)}
      asChild={!props.loading}
      className={cn(
        'flex items-start gap-3 rounded-md px-3 py-3.5 md:py-3',
        selected && 'bg-accent focus-surface',
      )}
      style={{ marginInline: 'calc(var(--spacing) * -3)' }}
    >
      {props.loading ? (
        lines
      ) : (
        <Link
          {...props.link}
          aria-current={selected || undefined}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) props.onPreview();
          }}
          // Filtering can put a different row under a stationary mouse.
          onMouseMove={selected ? undefined : (event) => props.onHover(event.currentTarget)}
          onMouseLeave={props.onLeave}
        >
          {lines}
        </Link>
      )}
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

type PreviewProps = {
  title: string;
  meta?: ReactNode;
  facts?: ReactNode;
  children: ReactNode;
} & (
  | {
      number?: string;
      href: string;
      /** How „Öffnen“ behaves, where a click does more than follow the address. */
      link?: Omit<ComponentProps<typeof Link>, 'href'>;
      /** What the result offers beside opening it. */
      action?: { label: string; icon: LucideIcon; onClick: () => void };
      onClose: () => void;
    }
  | { heading: ReactNode; loading?: boolean }
);

export function ListPreview(props: PreviewProps) {
  const { meta, facts, children } = props;
  const embedded = 'heading' in props;
  const loading = embedded && props.loading;
  const title = loading ? (
    <div className="flex h-7 items-center">
      <Skeleton className="h-4 w-32" />
    </div>
  ) : (
    props.title
  );
  return (
    <div className={cn('flex flex-col gap-1.5', !embedded && 'pt-1 pb-6')}>
      <div
        className={cn(
          'mb-1 flex items-center',
          loading && 'h-8',
          embedded ? 'gap-2.5 text-action text-muted-foreground wrap-anywhere' : 'gap-1.5',
        )}
      >
        {embedded ? (
          loading ? (
            <Skeleton className="h-3 w-1/3" />
          ) : (
            props.heading
          )
        ) : (
          <>
            <span className="min-w-0 flex-1 text-action tabular-nums text-muted-foreground wrap-anywhere">
              {props.number}
            </span>
            <Button variant="outline" size="sm" asChild>
              <Link {...props.link} href={props.href}>
                <ArrowUpRight />
                Öffnen
              </Link>
            </Button>
            {props.action && (
              <Button variant="outline" size="sm" onClick={props.action.onClick}>
                <props.action.icon />
                {props.action.label}
              </Button>
            )}
            <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={props.onClose}>
              <X />
            </Button>
          </>
        )}
      </div>
      <PreviewTitle>{title}</PreviewTitle>
      {meta && (
        <div
          className={cn(
            'flex flex-wrap items-center text-action text-muted-foreground',
            embedded ? 'gap-2 wrap-anywhere' : 'mt-0.5 mb-1 gap-2.5',
          )}
        >
          {meta}
        </div>
      )}
      {facts && (embedded ? <div className="mt-3.5 text-action wrap-anywhere">{facts}</div> : facts)}
      <div className={embedded ? 'mt-4.5 flex flex-wrap items-center gap-2' : 'mt-3 pt-1.5 grid gap-6'}>
        {children}
      </div>
    </div>
  );
}
