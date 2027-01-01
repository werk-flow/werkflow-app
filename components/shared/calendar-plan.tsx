'use client';

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { CALENDAR_WEEK_SCROLL_STYLE } from '@/components/shared/calendar-grid';
import { isKeyboardReachable } from '@/components/ui/keyboard-controls';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { SectionError } from '@/components/ui/section-error';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

/** The plan with a panel beside it. A stale plan keeps some height under its notice. */
export function CalendarPlanRow({
  stale,
  unconfirmed,
  children,
}: {
  stale: boolean;
  unconfirmed: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-1', stale ? 'min-h-16' : 'min-h-0')} {...unconfirmedMarker(unconfirmed)}>
      {children}
    </div>
  );
}

/** The one scroller of every view. It takes focus, so a keyboard can scroll it. */
export function CalendarPane({
  week,
  phoneQueue,
  busy,
  inert,
  scrollerRef,
  children,
}: {
  /** The week keeps its names column clear when a day scrolls into view. */
  week: boolean;
  /** The phone's undated queue moves in and out above the visits and restores the offset itself. */
  phoneQueue: boolean;
  busy: boolean;
  inert: boolean;
  scrollerRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <ScrollRegion
      name="calendar"
      axes="both"
      focusable={{ label: 'Kalenderansicht' }}
      className={cn(
        'flex-1 overscroll-none transition-opacity',
        inert && 'opacity-60',
        phoneQueue && '[overflow-anchor:none]',
      )}
      data-calendar-scroll-container=""
      style={week ? CALENDAR_WEEK_SCROLL_STYLE : undefined}
      aria-busy={busy || undefined}
      inert={inert || undefined}
      ref={scrollerRef}
    >
      {children}
    </ScrollRegion>
  );
}

/** What a phone shows until hydration knows the width. */
export function CalendarPhoneFrame({ children }: { children: ReactNode }) {
  return <div className="sm:hidden">{children}</div>;
}

/** One part of the plan that leaves the pane as a whole, without a box of its own unless it is inert. */
export function CalendarPlanPart({
  inert = false,
  phoneHidden = false,
  children,
}: {
  inert?: boolean | undefined;
  /** A `CalendarPhoneFrame` stands in its place on a phone. */
  phoneHidden?: boolean;
  children: ReactNode;
}) {
  return (
    <div inert={inert} className={phoneHidden ? 'contents max-sm:hidden' : inert ? 'opacity-60' : 'contents'}>
      {children}
    </div>
  );
}

/** The failed week's notice under its dates. It stays in view while the dates scroll sideways. */
export function CalendarGridNotice({ children }: { children: ReactNode }) {
  return <div className="sticky left-0 border-b py-2">{children}</div>;
}

/** The plan's own line while the notice stands in a panel. */
export function CalendarPlanText({ children }: { children: ReactNode }) {
  return <p className="p-4">{children}</p>;
}

type RetryProps = { title: string; onRetry: () => void; retryPending: boolean };

/** Hand focus to the recovered calendar only if the user stayed with the retry. */
export function CalendarRetry({
  title,
  children,
  className,
  onRetry,
  retryPending,
}: RetryProps & { children?: ReactNode; className?: string }) {
  const region = useRef<HTMLDivElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = region.current;
    const path = location.pathname;
    return () => {
      if (!node?.contains(document.activeElement)) return;
      const page = node.closest('main') ?? document.body;
      // React detaches the old region before mounting its replacement in this commit.
      queueMicrotask(() => {
        if (location.pathname !== path || document.activeElement !== document.body) return;
        const plan = page.querySelector<HTMLElement>('[data-calendar-scroll-container]');
        if (plan && isKeyboardReachable(plan)) plan.focus({ preventScroll: true });
      });
    };
  }, []);
  useLayoutEffect(() => {
    if (!retryPending && region.current === document.activeElement)
      retry.current?.focus({ preventScroll: true });
  }, [retryPending]);
  return (
    <div ref={region} tabIndex={-1}>
      <SectionError
        className={className}
        retryRef={retry}
        title={title}
        onRetry={() => {
          // The button disables while pending. Keep its keyboard place in the region.
          region.current?.focus({ preventScroll: true });
          onRetry();
        }}
        retryPending={retryPending}
      >
        {children}
      </SectionError>
    </div>
  );
}

/** Where a plan's notice stands decides its inset: over the page, inside a padded pane, or over a stale week. */
type CalendarNoticePlace = 'page' | 'pane' | 'stale' | 'stale-phone';

export function CalendarPlanNotice({ place, ...notice }: RetryProps & { place: CalendarNoticePlace }) {
  // A stale plan is inert. Keep focus in its notice until the plan can receive it.
  if (place === 'stale') return <CalendarRetry className="border-b py-2 sm:py-4" {...notice} />;
  if (place === 'stale-phone')
    return (
      // The phone queue comes before retry in the tab order. Lay the notice above
      // the plan after the old slot has saved its focus and visible bounds.
      <div className="order-first">
        <CalendarRetry className="border-b px-4 py-2 sm:py-4" {...notice} />
      </div>
    );
  return (
    <SectionError className={place === 'pane' ? 'px-4' : 'px-4 sm:px-6 md:px-8 2xl:px-10'} {...notice} />
  );
}
