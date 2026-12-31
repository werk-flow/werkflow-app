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
  value: number | string;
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

/** A small link button's own inset. */
const LINK_INSET = 'calc(var(--spacing) * 2.5)';

/**
 * The line above figures: what they count, then their period and a link. On a narrow page the period starts a
 * line of its own, and so does the link where both do not fit. The link's press area stands over its line without
 * making it higher; its inset hangs over, so its words start under the period.
 */
export function FiguresCaption({
  about,
  period,
  children,
}: {
  about: string;
  period: string;
  children: ReactNode;
}) {
  return (
    <div className="text-action text-muted-foreground">
      <span className="block lg:inline">{about}</span>
      <span className="hidden lg:inline"> · </span>
      <span className="mb-2 flex flex-wrap lg:inline" style={{ marginInline: `calc(${LINK_INSET} * -1)` }}>
        <span className="whitespace-nowrap" style={{ paddingInlineStart: LINK_INSET }}>
          {period}
        </span>{' '}
        <span className="flex h-5 items-center lg:inline">{children}</span>
      </span>
    </div>
  );
}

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
          loading={loading}
        />
      ))}
    </div>
  );
}
