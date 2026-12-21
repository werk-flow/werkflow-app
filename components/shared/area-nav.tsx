'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { ScrollRegion } from '@/components/ui/scroll-region';
import { INTERACTIVE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { cn } from '@/lib/utils';

export interface AreaNavItem {
  href: string;
  label: string;
  /** Match only the exact path; default matches the path and everything below it. */
  exact?: boolean;
}

// A deep link can open a route outside the visible part of the strip.
function showInStrip(link: HTMLAnchorElement | null): void {
  link?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Shares the tab row's appearance. Links keep route navigation and its current page. */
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
      <ScrollRegion name="area-nav" className={cn(tabStripClass(), '[scrollbar-width:none]')}>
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
              data-state={active ? 'active' : undefined}
              className={INTERACTIVE_TAB}
            >
              {item.label}
            </Link>
          );
        })}
      </ScrollRegion>
    </nav>
  );
}
