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
      <header className="flex md:hidden items-center justify-between border-b bg-card px-4 py-3 sticky top-0 z-30">
        <div className="h-9 w-9" />
        <Skeleton className="h-7 w-28" />
        <div className="w-9" />
      </header>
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
    </div>
  );
}
