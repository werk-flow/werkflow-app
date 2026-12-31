'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import type { StatusFamily } from '@/components/auftraege/status-classes';
import { figureClass } from '@/components/ui/figure';
import { FigureMarker } from '@/components/ui/figure-marker';
import { PlainButton, plainButtonClassName } from '@/components/ui/plain-button';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

type Figure = {
  label: string;
  /** Undefined until the figure's own read answers. */
  value: number | string | undefined;
  family?: StatusFamily;
  detail?: ReactNode;
  /** `onIntent` loads a destination in another area on the person's intent instead of when the figure shows. */
  action?: { label: string } & ({ href: string; onIntent?: true } | { onClick: () => void });
};

const CELL =
  'flex min-w-0 flex-1 flex-col items-start bg-panel px-3.5 py-3 text-left text-action leading-normal md:px-4 wrap-anywhere';

/** Holds the router alone: `useRouter` draws its component again on every navigation. */
function IntentLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      className={className}
      href={href}
      prefetch={false}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      {children}
    </Link>
  );
}

/** `memo` leaves the other cells still while one figure changes, as long as their `action` keeps its identity. */
const FigureCell = memo(function FigureCell({
  family,
  value,
  detail,
  label,
  action,
  loading,
  wide,
}: Figure & { loading: boolean; wide: boolean }) {
  const cell = cn(CELL, wide && 'col-span-2');
  if (loading)
    return (
      <div className={cell}>
        <Skeleton className="h-8 w-8" />
        <Skeleton className="mt-0.5">
          <span className="invisible">{label}</span>
        </Skeleton>
        {action && (
          <Skeleton className="mt-1.5 font-semibold">
            <span className="invisible">{action.label}</span>
          </Skeleton>
        )}
      </div>
    );
  const content = (
    <>
      <span className="flex flex-wrap items-center gap-2">
        {family && <FigureMarker family={family} />}
        <span className={figureClass('key')}>{value}</span>
        {detail}
      </span>
      <span className="mt-0.5 text-muted-foreground">{label}</span>
      {action && (
        <span className="mt-1.5 flex items-center gap-1 font-semibold text-primary-text hover:underline">
          {action.label}
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </span>
      )}
    </>
  );
  if (!action) return <div className={cell}>{content}</div>;
  if ('href' in action) {
    const FigureLink = action.onIntent ? IntentLink : Link;
    return (
      <FigureLink className={plainButtonClassName(cell, 'surface')} href={action.href}>
        {content}
      </FigureLink>
    );
  }
  return (
    <PlainButton focusAppearance="surface" className={cell} onClick={action.onClick}>
      {content}
    </PlainButton>
  );
});

export function ListFigures({ items, loading = false }: { items: readonly Figure[]; loading?: boolean }) {
  // Hidden while empty: no supported figures. The results own the empty state.
  if (!items.length) return null;
  return (
    <div className="list-figures grid grid-cols-2 md:flex gap-px overflow-hidden rounded-lg bg-border">
      {items.map((item, index) => (
        <FigureCell
          wide={index === items.length - 1 && index % 2 === 0}
          key={item.label}
          {...item}
          loading={loading || item.value === undefined}
        />
      ))}
    </div>
  );
}
