'use client';

import { useLayoutEffect, useRef } from 'react';
import { CalendarNotice } from '@/components/shared/calendar-page';
import { isKeyboardReachable } from '@/components/ui/keyboard-controls';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { SectionError } from '@/components/ui/section-error';
import type { CalendarPageRead } from './calendar-page-read';

/** A retry replaces the entire fallback. Hand focus to the new calendar only
 * when the user stayed with the retry through the route refresh. */
function useRetryFocus(isPending: boolean) {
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
    if (!isPending && region.current === document.activeElement)
      retry.current?.focus({ preventScroll: true });
  }, [isPending]);
  return { region, retry };
}

export function CalendarReadError({
  kind,
  embedded = false,
}: {
  kind: Exclude<CalendarPageRead['kind'], 'ready'>;
  embedded?: boolean;
}) {
  const { refresh, isPending } = useRouterRefresh();
  const { region, retry } = useRetryFocus(isPending);
  return (
    <CalendarNotice embedded={embedded}>
      <div ref={region} tabIndex={-1}>
        <SectionError
          retryRef={retry}
          title={
            kind === 'preferences_failed'
              ? 'Deine Kalenderansicht konnte nicht geladen werden'
              : 'Der Kalender konnte nicht geladen werden'
          }
          onRetry={() => {
            // The button disables while pending. Keep its keyboard place in the region.
            region.current?.focus({ preventScroll: true });
            refresh();
          }}
          retryPending={isPending}
        >
          {kind === 'members_failed'
            ? 'Die Mitarbeiterliste ist gerade nicht erreichbar.'
            : kind === 'window_failed'
              ? 'Die Termine und Arbeitszeiten sind gerade nicht erreichbar.'
              : undefined}
        </SectionError>
      </div>
    </CalendarNotice>
  );
}
