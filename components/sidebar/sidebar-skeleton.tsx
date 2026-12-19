import Image from 'next/image';

import { Skeleton } from '@/components/ui/skeleton';

/** The product's name on the rail, whose ground is dark in both themes. */
export function SidebarLogoImage() {
  return (
    <Image src="/logo-text-dark.svg" alt="WerkFlow" width={160} height={35} className="h-6 w-auto" priority />
  );
}

/** The sidebar until its member is known: the server's first frame and the app shell's while it hydrates. */
export function SidebarSkeleton({ search }: { search: boolean }) {
  return (
    <>
      <div className="flex h-8 items-center px-2">
        <SidebarLogoImage />
      </div>
      <Skeleton className="h-11 w-full rounded-md" />
      {search && <Skeleton className="h-8 w-full rounded-md" />}
      {/* Ten link bars. The list pulses as a whole, so each bar carries only its shape: as Skeletons,
          the layout's static shell sent their class names in every payload (lab byte counts). */}
      <nav
        aria-label="Hauptnavigation"
        className="min-h-0 flex-1 animate-pulse space-y-4 overflow-hidden px-2 pt-4"
      >
        {Array.from({ length: 10 }, (_, index) => (
          <p key={index} className="h-4 w-32 rounded-md bg-muted" />
        ))}
      </nav>
      <div className="flex items-center gap-2 border-t px-2 pt-2">
        <Skeleton className="size-7 rounded-full" />
        <Skeleton className="h-8 flex-1" />
      </div>
    </>
  );
}
