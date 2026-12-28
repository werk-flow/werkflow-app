'use client';

import { ChevronDown, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, memo, use, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';

import { AreaNav, isCurrentArea, type AreaNavItem } from '@/components/shared/area-nav';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

// Apart from AreaNav: every page that prefetches an area with tabs would load the grouped list.
// Without the sheet and its button, which settings-frame.tsx adds: the app shell loads this module for the
// organization switch, and sharing them with the shell cut one more script into every page's start.

type GroupItem = AreaNavItem & { icon: LucideIcon; shortDescription: string };
type GroupedNav = {
  ariaLabel: string;
  groups: readonly { label: string; items: readonly GroupItem[] }[];
};
/** The button that opens the grouped list, inside the settings frame. */
export const AreaPickerContext = createContext<ReactElement | null>(null);
const PICKER = Symbol('picker');
/** The picker's box beside the strip. */
export const AREA_PICKER_CLASS = '-my-1 -mr-3 flex size-11 shrink-0 items-center justify-center rounded-md';

// Only move the strip. A deep link, a late membership or a resize must never scroll the page.
// `placed`: the strip stands where the person left it, so only a new width moves it.
function keepInStrip(link: HTMLAnchorElement | null, placed: boolean, restored: HTMLElement | null) {
  const strip = link?.parentElement;
  if (!link || !strip) return;
  const reveal = (target: HTMLElement) => {
    const { left, right } = target.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft += left - bounds.left;
    else if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  };
  // If both links cannot fit, keep the restored keyboard focus in sight.
  const position = (revealCurrent: boolean) => {
    if (revealCurrent) reveal(link);
    if (restored && restored === document.activeElement) reveal(restored);
  };
  position(!placed);
  let width = strip.clientWidth;
  const observer = new ResizeObserver(() => {
    if (strip.clientWidth === width) return;
    width = strip.clientWidth;
    position(true);
  });
  observer.observe(strip);
  return () => observer.disconnect();
}

// Outside the component: a page that draws its own frame brings its own navigation, so the one whose sheet
// was used can be gone before the destination's title is there. Only one inside the frame is on the page at
// a time; the organization switch's loading screen, outside it, leaves all of this alone.
/** The link chosen in the sheet until its title has the focus; dropped once the person is somewhere else. */
let destination: string | null = null;
const mounted: { pathname: string | null; strip: HTMLElement | null; title: HTMLElement | null } = {
  pathname: null,
  strip: null,
  title: null,
};
/** What the navigation that just left hands to the one that replaces it in the same commit. */
let leftStrip: {
  pathname: string;
  scroll: number;
  /** The control with the focus: a link's address, or the button that opens the sheet. */
  focused: string | typeof PICKER | null;
} | null = null;

// The new route and the sheet's close can finish in either order. Focus
// only once the destination is current and the closing layer has let go.
export function focusDestination(href: string | null) {
  // Off the settings, nothing is left to focus.
  destination = mounted.pathname === null ? null : href;
  if (!destination || destination !== mounted.pathname) return;
  destination = null;
  // Someone who already went on, such as into the search, keeps the focus.
  if (document.activeElement !== document.body) return;
  const page = mounted.strip?.closest('main');
  const title = page?.querySelector<HTMLElement>('[data-area-title]') ?? page?.querySelector('h1');
  if (!title) return;
  mounted.title = title;
  title.tabIndex = -1;
  // The page keeps its scroll position across routes: focus also brings the new title into view.
  title.focus();
}

function focusedControl(): string | typeof PICKER | null {
  const active = document.activeElement;
  if (!active || !mounted.strip) return null;
  if (active === mounted.strip.nextElementSibling) return PICKER;
  return mounted.strip.contains(active) ? active.getAttribute('href') : null;
}

function linkTo(strip: HTMLElement | null, href: string): HTMLElement | null {
  return strip?.querySelector<HTMLElement>(`a[href="${CSS.escape(href)}"]`) ?? null;
}

/** The sheet closed without a choice. The button that opened it can be gone or on a page that is hidden by now. */
export function focusPicker() {
  const picker = mounted.strip?.nextElementSibling;
  if (picker instanceof HTMLElement) picker.focus();
}

/**
 * The phone's link strip with a button that opens the grouped list. The column replaces both from lg up.
 * Outside the settings frame it takes no input and shows the button's icon in the same place.
 */
export function SettingsNav({ groups, ariaLabel }: GroupedNav): ReactElement {
  const pathname = usePathname();
  const strip = useRef<HTMLDivElement>(null);
  const picker = use(AreaPickerContext);
  const inFrame = picker !== null;
  useLayoutEffect(() => {
    if (!inFrame) return;
    mounted.pathname = pathname;
    mounted.strip = strip.current;
    focusDestination(destination === pathname ? destination : null);
    const box = strip.current;
    return () => {
      const links = box?.querySelector('a')?.parentElement;
      leftStrip = links ? { pathname, scroll: links.scrollLeft, focused: focusedControl() } : null;
      mounted.pathname = null;
      // A loading screen's title goes with it: the page that replaces it in this commit takes the focus.
      if (mounted.title && document.activeElement === mounted.title) destination = pathname;
      mounted.title = null;
      queueMicrotask(() => {
        if (mounted.pathname === null) destination = null;
        leftStrip = null;
      });
    };
  }, [pathname, inFrame]);
  // The column replaces the strip there. Each page brings its own strip, so its hidden links and button would
  // be built again on every change of page.
  const hasColumn = useMediaQuery('(min-width: 64rem)');
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  // A role update can insert links before a current link that was already mounted.
  useLayoutEffect(() => {
    const link = strip.current?.querySelector<HTMLAnchorElement>('[aria-current]') ?? null;
    if (leftStrip && link?.parentElement) link.parentElement.scrollLeft = leftStrip.scroll;
    const focused = leftStrip?.focused;
    const target = typeof focused === 'string' ? (linkTo(strip.current, focused) ?? link) : null;
    const restored = target === document.activeElement ? null : target;
    if (focused === PICKER) focusPicker();
    restored?.focus({ preventScroll: true });
    return keepInStrip(link, leftStrip?.pathname === pathname, restored);
  }, [pathname, items, hasColumn]);
  return (
    // The picker centers on the strip, whose height follows the role. Its target may overhang the strip,
    // so the outer row keeps it below the page tools.
    <div className="flex min-h-11 items-end lg:hidden">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div ref={strip} className="min-w-0 flex-1" onClickCapture={() => (destination = null)}>
          {!hasColumn && <AreaNav items={items} ariaLabel={ariaLabel} />}
        </div>
        {!hasColumn &&
          (picker ?? (
            <span className={AREA_PICKER_CLASS}>
              <ChevronDown className="size-4" />
            </span>
          ))}
      </div>
    </div>
  );
}

export function SettingsNavColumn(props: GroupedNav) {
  return (
    <aside
      aria-label={props.ariaLabel}
      className="relative hidden w-56 shrink-0 border-r lg:flex lg:flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-1 py-4 md:pt-7 2xl:pt-8">
        <SettingsNavGroups groups={props.groups} />
      </div>
      {/* Reserve the last two lines for the focused link's description. */}
      <div className="h-13 shrink-0" />
    </aside>
  );
}

type Selection = (href: string) => void;

export function SettingsNavGroups({ groups, select }: Pick<GroupedNav, 'groups'> & { select?: Selection }) {
  const pathname = usePathname();
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <nav key={group.label} aria-label={group.label}>
          <p className={cn('mb-1 text-xs font-medium text-muted-foreground', select ? 'px-2' : 'px-1')}>
            {group.label}
          </p>
          {group.items.map((item) => (
            <GroupLink key={item.href} item={item} active={isCurrentArea(pathname, item)} select={select} />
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
        'group flex rounded-md text-sm font-medium wrap-anywhere focus-control',
        select ? 'min-h-11 items-start gap-2 p-2' : 'min-h-9 items-center gap-1.5 py-1 pl-1',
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
