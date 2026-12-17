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
      <div className="h-18 shrink-0 bg-sidebar md:hidden" />
    </div>
  );
}
