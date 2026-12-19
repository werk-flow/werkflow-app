import { Skeleton } from '@/components/ui/skeleton';
import { SidebarSkeleton } from './sidebar-skeleton';

/**
 * Full-page skeleton used as the PPR Suspense fallback for the app layout.
 * This is the static HTML shell that renders instantly before the client
 * provider tree hydrates. It does NOT render {children} because page
 * components need provider context to render.
 */
export function AppShellSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-background md:flex-row">
      <aside
        aria-label="Seitenleiste"
        data-shell-region="rail"
        className="rail hidden h-full w-62 shrink-0 flex-col gap-1 border-r px-2.5 py-2 md:flex"
      >
        <SidebarSkeleton search />
      </aside>
      <div className="min-h-0 flex-1 overflow-hidden">
        <main className="h-full overflow-hidden p-4 sm:p-6">
          <div className="space-y-4">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-64 w-full rounded-lg" />
          </div>
        </main>
      </div>
      {/* The phone's tab bar (phone-tab-bar.tsx): four tabs around the clock's free middle. */}
      <div data-shell-region="tabs" className="rail grid h-18 shrink-0 grid-cols-5 md:hidden">
        {[0, 1, 2, 3, 4].map((cell) =>
          cell === 2 ? (
            <span key={cell} />
          ) : (
            // A tab pulses as a whole; its symbol and word carry only their shapes (lab byte counts).
            <div key={cell} className="flex h-full animate-pulse flex-col items-center gap-1 pt-2.5">
              <p className="size-5.5 rounded-md bg-muted" />
              <p className="h-3 w-12 rounded-md bg-muted" />
            </div>
          ),
        )}
      </div>
    </div>
  );
}
