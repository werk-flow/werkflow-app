'use client';

import { memo, type ReactElement, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';

import { useOrganization } from '@/components/organization/organization-context';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { CountBadge } from '@/components/ui/badge';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';
import { openWorkAt } from './open-work';
import { SidebarLink } from './sidebar-link';
import { isNavItemActive, navItemsFor, type NavItem } from './sidebar-nav-items';

/** The links before and after the clock, by what the role opens most; the menu holds every link. */
const OFFICE_TABS = [['/aufgaben', '/auftraege'], ['/kalender']] as const;
const FIELD_TABS = [['/dashboard', '/kalender'], ['/aufgaben']] as const;

const TAB_CLASS =
  'flex h-full flex-col items-center gap-1 rounded-md pt-2 text-2xs leading-normal font-semibold';

/** The symbol above its word; the current place has its symbol in the rail's marker colour. */
function tabFace(Icon: NavItem['icon'], label: string, isActive: boolean): ReactElement {
  return (
    <>
      <Icon className={cn('size-5.5', isActive ? 'text-sidebar-primary' : 'text-muted-foreground')} />
      <span>{label}</span>
    </>
  );
}

/** Memoized, so a page change draws the tab the person left and the one they reached. */
const PhoneTab = memo(function PhoneTab({
  href,
  label,
  icon: Icon,
  isActive,
  count,
  words,
}: {
  href: string;
  label: string;
  icon: NavItem['icon'];
  isActive: boolean;
  count: number;
  words: string;
}): ReactElement {
  return (
    <SidebarLink
      href={href}
      aria-current={isActive ? 'page' : undefined}
      className={cn(TAB_CLASS, 'relative', isActive && 'text-accent-foreground')}
    >
      {tabFace(Icon, label, isActive)}
      {count > 0 && (
        <>
          <CountBadge tone="soft" size="phone" aria-hidden="true" className="absolute top-1 left-1/2 ml-1.5">
            {count}
          </CountBadge>
          <span className="sr-only">{`${count} ${words}`}</span>
        </>
      )}
    </SidebarLink>
  );
});

/**
 * The phone's navigation: three links and „Mehr“, which opens the menu with every link, around the
 * free middle where the clock dock puts its button (components/clock-fab.tsx).
 */
export function PhoneTabBar({
  isMenuOpen,
  onMenu,
}: {
  isMenuOpen: boolean;
  onMenu: () => void;
}): ReactElement {
  const { activeOrg } = useOrganization();
  const pathname = usePathname();
  const counts = useAttentionCounts();
  const links = navItemsFor(activeOrg?.role);
  const [before, after] = activeOrg && canDoOfficeWork(activeOrg.role) ? OFFICE_TABS : FIELD_TABS;

  const tabs = (hrefs: readonly string[]): ReactNode =>
    links
      .filter((link) => hrefs.includes(link.href))
      .map((link) => {
        const open = openWorkAt(link.href, counts);
        if (link.label === null)
          return (
            <span key={link.href} className={TAB_CLASS}>
              <Skeleton className="size-5.5" />
              <Skeleton className="h-3 w-12" />
            </span>
          );
        return (
          <PhoneTab
            key={link.href}
            href={link.href}
            label={link.label}
            icon={link.icon}
            isActive={isNavItemActive(link, pathname)}
            count={open?.count ?? 0}
            words={open?.words ?? ''}
          />
        );
      });

  return (
    <nav
      aria-label="Schnellzugriff"
      data-app-shell=""
      data-shell-region="tabs"
      className="rail grid h-18 shrink-0 grid-cols-5 md:hidden"
    >
      {tabs(before)}
      <span />
      {tabs(after)}
      <PlainButton onClick={onMenu} aria-expanded={isMenuOpen} className={TAB_CLASS}>
        {tabFace(Menu, 'Mehr', false)}
      </PlainButton>
    </nav>
  );
}
