'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { memo, type MouseEventHandler, type ReactElement } from 'react';

import { ScrollRegion } from '@/components/ui/scroll-region';
import { INTERACTIVE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { cn } from '@/lib/utils';

export interface AreaNavItem {
  href: string;
  label: string;
  /** Match only the exact path; default matches the path and everything below it. */
  exact?: boolean;
}

export function isCurrentArea(pathname: string, item: AreaNavItem): boolean {
  return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));
}

// A deep link can open a route outside the visible part of the strip.
function showInStrip(link: HTMLAnchorElement | null): void {
  link?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export type LinkTab = {
  href: string;
  label: string;
  active: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};

const StripLink = memo(function StripLink({ label, active, ...link }: LinkTab) {
  return (
    <Link
      {...link}
      aria-current={active ? 'page' : undefined}
      ref={active ? showInStrip : undefined}
      data-state={active ? 'active' : undefined}
      className={INTERACTIVE_TAB}
    >
      {label}
    </Link>
  );
});

export type LinkTabsProps = { label: string } & (
  | { loading: true; links: readonly Pick<LinkTab, 'label'>[] }
  | { loading?: false; links: readonly LinkTab[] }
);

/** Shares the tab row's appearance. Each view keeps its address, a new tab and the current page. */
export function LinkTabs(props: LinkTabsProps): ReactElement {
  if (props.loading)
    return (
      <ScrollRegion name="area-nav">
        <TabStripSkeleton labels={props.links.map(({ label }) => label)} />
      </ScrollRegion>
    );
  return (
    <nav aria-label={props.label}>
      <ScrollRegion name="area-nav" className={cn(tabStripClass(), '[scrollbar-width:none]')}>
        {props.links.map((link) => (
          // The address can change while the link keeps the focus.
          <StripLink key={link.label} {...link} />
        ))}
      </ScrollRegion>
    </nav>
  );
}

/** The route tabs of an area. */
export function AreaNav({
  items,
  ariaLabel,
}: {
  items: readonly AreaNavItem[];
  ariaLabel: string;
}): ReactElement {
  const pathname = usePathname();

  return (
    <LinkTabs
      label={ariaLabel}
      links={items.map((item) => ({
        href: item.href,
        label: item.label,
        active: isCurrentArea(pathname, item),
      }))}
    />
  );
}
