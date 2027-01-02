'use client';

import { CountBadge } from '@/components/ui/badge';
import {
  useState,
  useEffect,
  useRef,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { SidebarLink as Link } from './sidebar-link';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';

// The shell loads before every page. Without these imports, the bundler can cut the loaders in them into a
// script of their own, one more request on the way to /einstellungen/mitarbeiter and /zeiterfassung
// (audit:lab:office, lab.admin.settings-open and lab.admin.tasks-open). What they load still waits for its use.
import '@/components/settings/responsibility-delegation-lazy-dialog';
import '@/components/zeiterfassung/zeiterfassung-lazy-sections';
import { Skeleton } from '@/components/ui/skeleton';
import { logError } from '@/lib/logging';
import { restoreOfflineShell } from '@/lib/offline/service-worker-caches';
import { cn } from '@/lib/utils';
import { useOrganization } from '@/components/organization/organization-context';
import { SidebarProfileCard } from '@/components/sidebar/sidebar-profile-card';
import { LogoImage } from '@/components/shared/logo-image';
import { usePageBodies } from '@/components/shared/page-body-keyboard-scroll';
import { AttentionCountProvider, useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { ProblemReportButton } from '@/components/problem-reports/problem-report-button';
import { ProblemReportLauncher } from '@/components/problem-reports/problem-report-launcher';
import { GlobalSearchButton } from '@/components/search/global-search-button';
import type { OrgRole } from '@/lib/roles';
import type { AttentionCounts } from '@/lib/attention/types';
import { MobileDrawer } from './mobile-drawer';
import { openWorkAt } from './open-work';
import { OrgSwitchOverlay } from './org-switch-overlay';
import { PhoneTabBar } from './phone-tab-bar';
import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import { isNavItemActive, navItemsFor, type NavGroupName, type NavItem } from './sidebar-nav-items';
import { ServerNavEntryContext, useShownServerNavEntries, type ServerNavEntry } from './server-nav-entry';
import { SidebarSkeleton } from './sidebar-skeleton';

const OrganizationSwitcher = dynamic(
  () => import('@/components/organization/organization-switcher').then((mod) => mod.OrganizationSwitcher),
  {
    ssr: false,
    loading: () => <Skeleton className="h-11 w-full" />,
  },
);

const IosInstallHint = dynamic(
  () => import('@/components/shared/ios-install-hint').then((mod) => mod.IosInstallHint),
  { ssr: false, loading: () => null },
);

const subscribeNever = (): (() => void) => () => {};
const onServer = (): boolean => false;

/**
 * iOS browsers have no install prompt, so the field role gets a hint there,
 * outside the installed app. iPadOS reports a Mac with touch. Every other
 * browser never downloads the hint's module.
 */
function needsIosInstallHint(): boolean {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return ios && !window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * The installable app shell's page side, run after the load event so it adds
 * nothing to the first paint. It registers the service worker (production
 * only: development files change on every edit) and asks it to refill its
 * static shell: signing in navigates on the client, so a shell a sign-out
 * deleted comes back here. Every cold start needs this much; the iOS hint runs
 * only sometimes and loads lazily, since a chunk loaded after the load event
 * still costs the cold start a request. The cache clear is the exception: a
 * sign-out must never wait for a chunk, so it is a small static import.
 */
function useOfflineShell(): void {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const start = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then(restoreOfflineShell)
        .catch((error: unknown) => logError('AppShell: service worker registration failed', error));
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => window.removeEventListener('load', start);
  }, []);
}

// Context for sidebar state
type SidebarContextType = {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
};

const SidebarContext = createContext<SidebarContextType | null>(null);

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar must be used within AppShell');
  }
  return context;
}

/** What the phone menu does on a navigation and on its report row. */
type SidebarPresses = { onNavigate?: (() => void) | undefined; onReport?: (() => void) | undefined };

type SidebarRow = {
  item: Pick<NavItem, 'href' | 'label' | 'group' | 'activePrefix'>;
  icon: React.ReactNode;
};
type SidebarGroup = { name: NavGroupName; rows: SidebarRow[] };

function useSidebarGroups(role: OrgRole | undefined): SidebarGroup[] {
  const serverEntries = useShownServerNavEntries();
  const rows = navItemsFor(role).map(
    (item): SidebarRow => ({ item, icon: <item.icon className="size-4.5" /> }),
  );
  const serverRows = serverEntries.map(
    ({ href, label, group, icon }): SidebarRow => ({ item: { href, label, group }, icon }),
  );
  rows.splice(rows.findIndex((row) => row.item.href === '/aufgaben') + 1, 0, ...serverRows);
  const groups: SidebarGroup[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.name === row.item.group) last.rows.push(row);
    else groups.push({ name: row.item.group, rows: [row] });
  }
  return groups;
}

/** More links than this do not fit an 800 px high window at the usual row height (tests/ui-contracts/sidebar.spec.ts). */
const MOST_ROWS_AT_FULL_HEIGHT = 17;

/** The work that waits behind a link, as a number to see and a sentence to hear. */
function OpenWorkCount({ count, words, isActive }: { count: number; words: string; isActive: boolean }) {
  return (
    <>
      <CountBadge tone={isActive ? 'current' : 'soft'} aria-hidden="true" data-testid="sidebar-badge">
        {count}
      </CountBadge>
      <span className="sr-only">{`${count} ${words}`}</span>
    </>
  );
}

// Sidebar content component (shared between desktop and mobile). On the phone the search and
// the report stand at the top of every page, so only the desktop sidebar shows them.
function SidebarContent({ onNavigate, onReport, desktop }: SidebarPresses & { desktop: boolean }) {
  const pathname = usePathname();
  const counts = useAttentionCounts();
  const { activeOrg } = useOrganization();
  const groups = useSidebarGroups(activeOrg?.role);
  const handleNavClick = () => onNavigate?.();
  const rowCount = groups.reduce((sum, { rows }) => sum + rows.length, 0);
  // The phone's menu scrolls and is pressed with a finger; the desktop shows every link at once.
  const rowHeight = cn('h-9', rowCount > MOST_ROWS_AT_FULL_HEIGHT ? 'md:h-7' : 'md:h-7.5');

  return (
    <>
      <div className="flex h-8 shrink-0 items-center justify-between px-2">
        <Link href="/dashboard" onClick={handleNavClick} className="flex items-center rounded-sm">
          <LogoImage ground="dark" className="h-6" />
        </Link>
        {desktop && <ProblemReportButton placement="sidebar" />}
      </div>

      <OrganizationSwitcher />
      {desktop && <GlobalSearchButton placement="sidebar" />}

      <nav
        aria-label="Hauptnavigation"
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pt-1"
      >
        {groups.map(({ name, rows }) => (
          <div key={name}>
            {name !== 'Start' && (
              <p aria-hidden="true" className="h-4.5 px-2 text-xs font-medium text-muted-foreground">
                {name}
              </p>
            )}
            <ul aria-label={name}>
              {rows.map(({ item, icon }) => {
                const isActive = isNavItemActive(item, pathname);
                const open = openWorkAt(item.href, counts);
                if (item.label === null)
                  return (
                    <li key={item.href} className={cn('flex items-center px-2', rowHeight)}>
                      <Skeleton className="h-4 w-32" />
                    </li>
                  );
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={handleNavClick}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-md px-2 text-action',
                        rowHeight,
                        isActive
                          ? 'bg-accent font-semibold text-accent-foreground'
                          : 'font-medium hover:bg-hover',
                      )}
                    >
                      <span className={isActive ? 'text-sidebar-primary' : 'text-muted-foreground'}>
                        {icon}
                      </span>
                      <span className="flex-1">{item.label}</span>
                      {open && open.count > 0 && <OpenWorkCount {...open} isActive={isActive} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* The line marks where the phone's scrolling links end: what follows is always in sight. */}
      <div className="border-t pt-2">
        {!desktop && <ProblemReportButton placement="menu" onPress={onReport} />}
        <SidebarProfileCard role={activeOrg?.role} onNavigate={onNavigate} />
      </div>
    </>
  );
}

// Wraps SidebarContent with a loading check for provider hydration
function DynamicSidebarContent({ desktop, ...presses }: SidebarPresses & { desktop: boolean }) {
  const { isLoading } = useOrganization();
  return isLoading ? <SidebarSkeleton search={desktop} /> : <SidebarContent {...presses} desktop={desktop} />;
}

// Desktop sidebar
function DesktopSidebar() {
  return (
    // `data-app-shell` marks the chrome every page repeats; the interaction audit presses it once per state.
    <aside
      aria-label="Seitenleiste"
      data-app-shell=""
      data-shell-region="rail"
      className="rail hidden h-full w-62 shrink-0 flex-col gap-0.5 border-r px-2.5 py-2 md:flex"
    >
      <DynamicSidebarContent desktop />
    </aside>
  );
}

/** The phone's search and report, on the page header's first line (components/shared/page-header.tsx). */
function PhoneTools() {
  return (
    <div data-app-shell="" className="absolute top-1 right-1 z-20 flex md:hidden">
      <GlobalSearchButton placement="header" />
      <ProblemReportButton placement="header" />
    </div>
  );
}

const NO_SERVER_NAV_ENTRIES: readonly ServerNavEntry[] = [];

// Main app shell component — static frame with no direct data dependencies
export function AppShell({
  children,
  initialAttentionCounts,
  initialOrganizationId,
  serverNavEntries = NO_SERVER_NAV_ENTRIES,
}: {
  children: React.ReactNode;
  initialAttentionCounts?: AttentionCounts;
  initialOrganizationId?: string | null;
  serverNavEntries?: readonly ServerNavEntry[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const { isSwitchingOrg, activeOrg, switchTarget } = useOrganization();
  const showIosInstallHint = useSyncExternalStore(subscribeNever, needsIosInstallHint, onServer);
  useOfflineShell();
  const mainRef = useRef<HTMLElement>(null);
  usePageBodies(mainRef);

  return (
    <SidebarContext.Provider value={useMemo(() => ({ isOpen, setIsOpen }), [isOpen])}>
      <ServerNavEntryContext.Provider value={serverNavEntries}>
        <AttentionCountProvider
          initialCounts={initialAttentionCounts}
          initialOrganizationId={initialOrganizationId}
        >
          <ProblemReportLauncher>
            <div className="flex h-dvh w-full flex-col overflow-hidden overscroll-none bg-background md:flex-row">
              <DesktopSidebar />
              <MobileDrawer isOpen={isOpen} onClose={closeDrawer}>
                {(report) => (
                  <DynamicSidebarContent desktop={false} onNavigate={closeDrawer} onReport={report} />
                )}
              </MobileDrawer>
              {/* Clipped, not hidden: a hidden frame still scrolls when a page's unseen absolute control (a file
                  input, a select's native twin) reaches below it. Selection bars dock to this frame, so the page
                  body itself stays unpositioned. `--shell-actions` is what the page's first line leaves free at its
                  end for the phone's search and report, in an organization switch's loading screen too. */}
              <div className="relative min-h-0 min-w-0 flex-1 overflow-clip [--shell-actions:--spacing(20)] md:[--shell-actions:0px]">
                <PhoneTools />
                <main
                  ref={mainRef}
                  aria-hidden={isSwitchingOrg}
                  // The field worker's phone gets 44 px touch targets (components/ui/field-worker-targets.ts),
                  // in a switch's loading screen too, which has the shape of the role it leads to.
                  data-field-worker={(switchTarget ?? activeOrg)?.role === 'employee' ? '' : undefined}
                  className={cn(
                    // A failed page has no header to hold the phone's search and report: it starts below them.
                    'h-full overflow-hidden max-md:not-has-[header]:pt-13',
                    isSwitchingOrg && 'pointer-events-none opacity-0',
                  )}
                >
                  {children}
                </main>
                <OrgSwitchOverlay />
                {activeOrg?.role === 'employee' && showIosInstallHint && <IosInstallHint />}
              </div>
              <PhoneTabBar isMenuOpen={isOpen} onMenu={openDrawer} />
            </div>
            <UnsentWorkHost />
          </ProblemReportLauncher>
        </AttentionCountProvider>
      </ServerNavEntryContext.Provider>
    </SidebarContext.Provider>
  );
}
