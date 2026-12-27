import { Skeleton } from '@/components/ui/skeleton';

/** The product's name on the rail, whose ground is dark in both themes. */
export function SidebarLogoImage() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- next/image serves an SVG as it is, and its library would be on every page
    <img
      src="/logo-text-dark.svg"
      alt="WerkFlow"
      width={160}
      height={35}
      className="h-6 w-auto"
      decoding="async"
      fetchPriority="high"
    />
  );
}

export function ProfileCardSkeleton() {
  return (
    <div className="flex items-center gap-2.5 px-2 py-1.5">
      <Skeleton className="size-7 rounded-full" />
      <Skeleton className="h-9 flex-1" />
    </div>
  );
}

/** The sidebar until its member is known: the server's first frame and the app shell's while it hydrates. */
export function SidebarSkeleton({ search }: { search: boolean }) {
  return (
    <>
      <div className="flex h-8 items-center px-2">
        <SidebarLogoImage />
      </div>
      <Skeleton className="h-11 w-full" />
      {search && <Skeleton className="h-8 w-full" />}
      {/* Ten link bars, drawn by `static-links` (app/globals.css). */}
      <nav
        aria-label="Hauptnavigation"
        className="static-links min-h-0 flex-1 space-y-4 overflow-hidden px-2 pt-4"
      >
        {Array.from({ length: 10 }, (_, index) => (
          <p key={index} />
        ))}
      </nav>
      <div className="border-t pt-2">
        <ProfileCardSkeleton />
      </div>
    </>
  );
}
