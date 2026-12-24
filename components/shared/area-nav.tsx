'use client';

import { ChevronDown, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

import { PlainButton } from '@/components/ui/plain-button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { INTERACTIVE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { cn } from '@/lib/utils';

export interface AreaNavItem {
  href: string;
  label: string;
  /** Match only the exact path; default matches the path and everything below it. */
  exact?: boolean;
}

type GroupItem = AreaNavItem & { icon: LucideIcon; shortDescription: string };
type GroupedNav = {
  ariaLabel: string;
  groups: readonly { label: string; items: readonly GroupItem[] }[];
};

function isCurrent(pathname: string, item: AreaNavItem) {
  return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));
}

// Only move the strip. A deep link, a late membership or a resize must never scroll the page.
function showInStrip(link: HTMLAnchorElement | null) {
  const strip = link?.parentElement;
  if (!link || !strip) return;
  const reveal = () => {
    const { left, right } = link.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft += left - bounds.left;
    else if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  };
  reveal();
  const observer = new ResizeObserver(reveal);
  observer.observe(strip);
  return () => observer.disconnect();
}

const StripLink = memo(function StripLink({ item, active }: { item: AreaNavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      data-state={active ? 'active' : undefined}
      className={INTERACTIVE_TAB}
    >
      {item.label}
    </Link>
  );
});

/** Route links share the tab row's appearance. A grouped area has a column from lg up. */
export function AreaNav(
  props: GroupedNav | { items: readonly AreaNavItem[]; ariaLabel: string },
): ReactElement {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // The new route and the sheet's close can finish in either order. Focus
  // only once the destination is current and the closing layer has let go.
  const destination = useRef<string | null>(null);
  const current = useRef(pathname);
  const focusDestination = useCallback((href: string | null) => {
    destination.current = href;
    if (!href || href !== current.current) return;
    const page = nav.current?.closest('main');
    const title = page?.querySelector<HTMLElement>('[data-area-title]') ?? page?.querySelector('h1');
    if (!title) return;
    destination.current = null;
    title.tabIndex = -1;
    // The page keeps its scroll position across routes: focus also brings the new title into view.
    title.focus();
  }, []);
  useLayoutEffect(() => {
    current.current = pathname;
    focusDestination(destination.current);
  }, [pathname, focusDestination]);
  const grouped = 'groups' in props;
  const entries = grouped ? props.groups : props.items;
  // A role update can insert links before a current link that was already mounted.
  useLayoutEffect(
    () => showInStrip(nav.current?.querySelector<HTMLAnchorElement>('[aria-current]') ?? null),
    [pathname, entries],
  );
  const items = grouped ? props.groups.flatMap((group) => group.items) : props.items;
  const strip = (
    <nav ref={nav} aria-label={props.ariaLabel} className={grouped ? 'min-w-0 flex-1' : undefined}>
      <ScrollRegion name="area-nav" className={cn(tabStripClass(), '[scrollbar-width:none]')}>
        {items.map((item) => (
          <StripLink key={item.href} item={item} active={isCurrent(pathname, item)} />
        ))}
      </ScrollRegion>
    </nav>
  );
  if (!grouped) return strip;
  return (
    // The picker centers on the strip, whose height follows the role. Its target may overhang the strip,
    // so the outer row keeps it below the page tools.
    <div className="flex min-h-11 items-end lg:hidden">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {strip}
        <AreaPicker {...props} onDismiss={focusDestination} />
      </div>
    </div>
  );
}

export function AreaNavColumn(props: GroupedNav) {
  return (
    <aside
      aria-label={props.ariaLabel}
      className="relative hidden w-56 shrink-0 border-r lg:flex lg:flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-4 md:pt-7 2xl:pt-8">
        <Groups groups={props.groups} />
      </div>
      {/* Reserve the last two lines for the focused link's description. */}
      <div className="h-13 shrink-0" />
    </aside>
  );
}

type Selection = (href: string) => void;

function Groups({ groups, select }: Pick<GroupedNav, 'groups'> & { select?: Selection }) {
  const pathname = usePathname();
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <nav key={group.label} aria-label={group.label}>
          <p className="mb-1 px-2 text-xs font-medium text-muted-foreground">{group.label}</p>
          {group.items.map((item) => (
            <GroupLink key={item.href} item={item} active={isCurrent(pathname, item)} select={select} />
          ))}
        </nav>
      ))}
    </div>
  );
}

const GroupLink = memo(function GroupLink({
  item,
  active,
  select,
}: {
  item: GroupItem;
  active: boolean;
  select: Selection | undefined;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      aria-label={item.label}
      aria-description={item.shortDescription}
      title={select ? undefined : item.shortDescription}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) select?.(item.href);
      }}
      className={cn(
        'group flex gap-2 rounded-md px-2 text-sm font-medium wrap-anywhere focus-control',
        select ? 'min-h-11 items-start py-2' : 'min-h-9 items-center py-1',
        PRESS_FEEDBACK_CLASS,
        active
          ? 'bg-accent text-accent-foreground'
          : 'text-muted-foreground hover:bg-hover hover:text-foreground',
      )}
    >
      <Icon aria-hidden="true" className={cn('size-4 shrink-0', select && 'mt-0.5')} />
      <span className="min-w-0">
        {item.label}
        <span
          aria-hidden="true"
          className={cn(
            'block text-xs font-normal text-muted-foreground',
            !select &&
              'pointer-events-none absolute inset-x-0 bottom-0 p-3 opacity-0 group-focus-within:opacity-100',
          )}
        >
          {item.shortDescription}
        </span>
      </span>
    </Link>
  );
});

const AreaPicker = memo(function AreaPicker({
  groups,
  ariaLabel,
  onDismiss,
}: GroupedNav & { onDismiss: (href: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const selected = useRef<string | null>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <PlainButton
          aria-label={ariaLabel}
          title={ariaLabel}
          className="-my-1 -mr-3 flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-hover"
        >
          <ChevronDown className="size-4" />
        </PlainButton>
      </SheetTrigger>
      <SheetContent
        size="panel"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (selected.current) event.preventDefault();
          onDismiss(selected.current);
          selected.current = null;
        }}
      >
        <SheetTitle className="border-b p-4 pr-12">{ariaLabel}</SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <Groups
            groups={groups}
            select={(href) => {
              selected.current = href;
              setOpen(false);
            }}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
});
