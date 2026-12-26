import { CalendarPlus } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';

// Apart from the week's skeletons, which the shell's organization switch
// loads on every page: the start page alone renders this one.

/** The section's heading, the same while it loads and after. Admin and Büro get the way to the planning. */
export function onCallNowHeading(canPlan: boolean) {
  return {
    title: 'Bereitschaft jetzt',
    note: 'Wer außerhalb der Arbeitszeit erreichbar ist.',
    ...(canPlan && {
      action: { label: 'Bereitschaft planen', icon: CalendarPlus, href: '/service/bereitschaft' },
    }),
  };
}

/** One running shift: its sign, a name with its number, and the shift. */
export function OnCallNowRowsSkeleton() {
  return (
    <div className="flex gap-3 py-2" aria-hidden="true">
      <div className="flex h-11 items-center">
        <Skeleton className="size-8 rounded-full" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex h-11 items-center justify-between gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-5 w-28" />
        </div>
        <Skeleton className="h-4 w-48" />
      </div>
    </div>
  );
}

/** „Bereitschaft jetzt“ on a page that still loads. */
export function OnCallNowSkeleton({ canPlan = false }: { canPlan?: boolean }) {
  return (
    <Section
      {...onCallNowHeading(canPlan)}
      state={{ kind: 'loading', skeleton: <OnCallNowRowsSkeleton /> }}
    />
  );
}
