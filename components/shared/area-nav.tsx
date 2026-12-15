'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { ScrollRegion } from '@/components/ui/scroll-region';
import {
  FIELD_WORKER_AUTO_HEIGHT_CLASS,
  FIELD_WORKER_TARGET_CLASS,
} from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

export interface AreaNavItem {
  href: string;
  label: string;
  /** Match only the exact path; default matches the path and everything below it. */
  exact?: boolean;
}

/**
 * Route-level subnavigation for an area with subpages (Zeiterfassung,
 * Service). Underlined tabs on the header's bottom edge, driven by the
 * pathname, so they never look like the in-page state tabs (shadcn `Tabs`,
 * filled pills). Lives in the area's `layout.tsx` inside `PageHeader`'s
 * `nav` slot, so it stays on screen across subpages and loading states.
 * Scrolls within itself on narrow screens instead of widening the page, and
 * brings the current item into view, so the strip always shows where the
 * user is.
 */
function showInStrip(link: HTMLAnchorElement | null): void {
  link?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function AreaNav({
  items,
  ariaLabel,
}: {
  items: readonly AreaNavItem[];
  ariaLabel: string;
}): ReactElement {
  const pathname = usePathname();

  return (
    <nav aria-label={ariaLabel}>
      <ScrollRegion name="area-nav" className="-mx-4 px-4 sm:-mx-6 sm:px-6 [scrollbar-width:none]">
        <div className={cn('flex h-9 gap-1 whitespace-nowrap', FIELD_WORKER_AUTO_HEIGHT_CLASS)}>
          {items.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                ref={active ? showInStrip : undefined}
                className={cn(
                  'flex shrink-0 items-center border-b-2 px-3 text-sm font-medium transition-colors focus-control',
                  PRESS_FEEDBACK_CLASS,
                  FIELD_WORKER_TARGET_CLASS,
                  active
                    ? 'border-primary-text text-primary-text'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </ScrollRegion>
    </nav>
  );
}
