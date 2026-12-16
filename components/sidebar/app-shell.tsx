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
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Menu } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { logError } from '@/lib/logging';
import { restoreOfflineShell } from '@/lib/offline/service-worker-caches';
import { cn } from '@/lib/utils';
import { useOrganization } from '@/components/organization/organization-context';
import { SidebarProfileCard } from '@/components/sidebar/sidebar-profile-card';
import { usePageBodyKeyboardScroll } from '@/components/shared/page-body-keyboard-scroll';
import { AttentionCountProvider, useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { ProblemReportButton } from '@/components/problem-reports/problem-report-button';
import { ProblemReportLauncher } from '@/components/problem-reports/problem-report-launcher';
import { GlobalSearchButton } from '@/components/search/global-search-button';
import type { AttentionCounts } from '@/lib/attention/types';
import { MobileDrawer } from './mobile-drawer';
import { OrgSwitchOverlay } from './org-switch-overlay';
import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import { isNavItemActive, navItemsFor, type NavGroupName, type NavItem } from './sidebar-nav-items';
import { SidebarLogoImage, SidebarSkeleton } from './sidebar-skeleton';

const OrganizationSwitcher = dynamic(
  () => import('@/components/organization/organization-switcher').then((mod) => mod.OrganizationSwitcher),
  {
    ssr: false,
    loading: () => <Skeleton className="h-11 w-full rounded-md" />,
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

/**
 * A sidebar entry the server renders, shown below „Aufgaben“ in the member's organizations in
 * `organizationIds` only. The layout passes it only when one exists, so no other member's start-up
 * carries its label, icon or route.
 */
export type ServerNavEntry = {
  href: string;
  label: string;
  group: NavGroupName;
  icon: React.ReactNode;
  organizationIds: readonly string[];
};

const ServerNavEntryContext = createContext<ServerNavEntry | undefined>(undefined);

type SidebarRow = {
  item: Pick<NavItem, 'href' | 'label' | 'group' | 'activePrefix'>;
  icon: React.ReactNode;
};
type SidebarGroup = { name: NavGroupName; rows: SidebarRow[] };

function useSidebarGroups(): SidebarGroup[] {
  const { activeOrg } = useOrganization();
  const serverEntry = useContext(ServerNavEntryContext);
  const rows = navItemsFor(activeOrg?.role).map(
    (item): SidebarRow => ({ item, icon: <item.icon className="size-4.5" /> }),
  );
  if (serverEntry && activeOrg && serverEntry.organizationIds.includes(activeOrg.orgId)) {
    const { href, label, group, icon } = serverEntry;
    rows.splice(rows.findIndex((row) => row.item.href === '/aufgaben') + 1, 0, {
      item: { href, label, group },
      icon,
    });
  }
  const groups: SidebarGroup[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.name === row.item.group) last.rows.push(row);
    else groups.push({ name: row.item.group, rows: [row] });
  }
  return groups;
}

/** How much waits behind a link, with its words. The counts already exclude what the viewer cannot act on. */
function openWorkAt(
  href: string,
  counts: ReturnType<typeof useAttentionCounts>,
): { count: number; words: string } | undefined {
  if (href === '/aufgaben')
    return {
      count: counts.actionableCount + counts.unreadNotificationCount,
      words: 'offene Aufgaben und Benachrichtigungen',
    };
  if (href === '/zeiterfassung') return { count: counts.approvalsCount, words: 'ausstehende Freigaben' };
  return undefined;
}

// Sidebar content component (shared between desktop and mobile). The phone
// header carries the search and the report icon, so only the desktop sidebar shows them.
function SidebarContent({ onNavigate, onReport, desktop }: SidebarPresses & { desktop: boolean }) {
  const pathname = usePathname();
  const counts = useAttentionCounts();
  const groups = useSidebarGroups();
  const handleNavClick = () => onNavigate?.();

  return (
    <>
      <div className="flex h-8 shrink-0 items-center justify-between px-2">
        <Link href="/dashboard" onClick={handleNavClick} className="flex items-center rounded-sm">
          <SidebarLogoImage />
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
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={handleNavClick}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        // The phone's menu scrolls and is pressed with a finger; the desktop shows every link at once.
                        'flex h-9 items-center gap-2.5 rounded-md px-2 text-action md:h-7.5',
                        isActive
                          ? 'bg-accent font-semibold text-accent-foreground'
                          : 'font-medium hover:bg-hover',
                      )}
                    >
                      <span className={isActive ? 'text-sidebar-primary' : 'text-muted-foreground'}>
                        {icon}
                      </span>
                      <span className="flex-1">{item.label}</span>
                      {open && open.count > 0 && (
                        <>
                          <CountBadge tone="soft" aria-hidden="true" data-testid="sidebar-badge">
                            {open.count}
                          </CountBadge>
                          <span className="sr-only">{`${open.count} ${open.words}`}</span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* The line marks where the phone's scrolling links end: what follows is always in sight. */}
      <div className="border-t pt-1">
        {!desktop && <ProblemReportButton placement="menu" onPress={onReport} />}
        <SidebarProfileCard onNavigate={onNavigate} />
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
      className="rail hidden h-full w-62 shrink-0 flex-col gap-1 border-r px-2.5 py-2 md:flex"
    >
      <DynamicSidebarContent desktop />
    </aside>
  );
}

// Mobile header with hamburger menu
function MobileHeader() {
  const { isOpen, setIsOpen } = useSidebar();

  return (
    // Two equal sides keep the logo centered. The layout reuses classes every
    // page's stylesheet already carries, so the header adds no utility to it.
    <header
      data-app-shell=""
      className="flex md:hidden items-center border-b bg-card px-4 py-2 sticky top-0 z-30"
    >
      <div className="flex flex-1">
        <Button
          variant="ghost"
          size="icon"
          label="Menü öffnen"
          onClick={() => setIsOpen(!isOpen)}
          className="-ml-1 size-11"
        >
          <Menu className="h-5 w-5" />
        </Button>
      </div>

      <Link href="/dashboard" className="flex items-center">
        {/* Light mode logo */}
        <Image
          src="/logo-text-light.svg"
          alt="WerkFlow"
          width={120}
          height={26}
          className="h-7 w-auto dark:hidden"
          priority
        />
        {/* Dark mode logo */}
        <Image
          src="/logo-text-dark.svg"
          alt="WerkFlow"
          width={120}
          height={26}
          className="hidden h-7 w-auto dark:block"
          priority
        />
      </Link>

      <div className="flex flex-1 justify-end">
        <div className="-mx-1 flex items-center">
          <GlobalSearchButton placement="header" />
          <ProblemReportButton placement="header" />
        </div>
      </div>
    </header>
  );
}

// Main app shell component — static frame with no direct data dependencies
export function AppShell({
  children,
  initialAttentionCounts,
  initialOrganizationId,
  serverNavEntry,
}: {
  children: React.ReactNode;
  initialAttentionCounts?: AttentionCounts;
  initialOrganizationId?: string | null;
  serverNavEntry?: ServerNavEntry;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const closeDrawer = useCallback(() => setIsOpen(false), []);
  const { isSwitchingOrg, activeOrg } = useOrganization();
  const showIosInstallHint = useSyncExternalStore(subscribeNever, needsIosInstallHint, onServer);
  useOfflineShell();
  const mainRef = useRef<HTMLElement>(null);
  usePageBodyKeyboardScroll(mainRef);

  return (
    <SidebarContext.Provider value={useMemo(() => ({ isOpen, setIsOpen }), [isOpen])}>
      <ServerNavEntryContext.Provider value={serverNavEntry}>
        <AttentionCountProvider
          initialCounts={initialAttentionCounts}
          initialOrganizationId={initialOrganizationId}
        >
          <ProblemReportLauncher>
            <div className="flex h-dvh w-full flex-col overflow-hidden overscroll-none bg-background md:flex-row">
              <MobileHeader />
              <DesktopSidebar />
              <MobileDrawer isOpen={isOpen} onClose={closeDrawer}>
                {(report) => (
                  <DynamicSidebarContent desktop={false} onNavigate={closeDrawer} onReport={report} />
                )}
              </MobileDrawer>
              <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                <main
                  ref={mainRef}
                  aria-hidden={isSwitchingOrg}
                  // The field worker's phone gets 44 px touch targets (components/ui/field-worker-targets.ts).
                  data-field-worker={activeOrg?.role === 'employee' ? '' : undefined}
                  className={cn('h-full overflow-hidden', isSwitchingOrg && 'pointer-events-none opacity-0')}
                >
                  {children}
                </main>
                <OrgSwitchOverlay />
                {activeOrg?.role === 'employee' && showIosInstallHint && <IosInstallHint />}
              </div>
            </div>
            <UnsentWorkHost />
          </ProblemReportLauncher>
        </AttentionCountProvider>
      </ServerNavEntryContext.Provider>
    </SidebarContext.Provider>
  );
}
