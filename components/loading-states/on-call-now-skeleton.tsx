import { CalendarPlus } from 'lucide-react';
import type { ReactNode } from 'react';

import { Section } from '@/components/shared/section';
import { KindIcon } from '@/components/ui/kind-icon';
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

/** The first line holds one direct call per person, with the shift details underneath. */
export function OnCallShiftRow({ children }: { children?: ReactNode }) {
  return (
    <li className="flex gap-3 py-2">
      <div className="flex h-11 items-center">
        {children ? <KindIcon kind="onCall" /> : <Skeleton className="size-8 rounded-full" />}
      </div>
      <div className="min-w-0 flex-1">
        {children ?? (
          <>
            <div className="flex h-11 items-center justify-between gap-3">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-28" />
            </div>
            <Skeleton className="h-4 w-full max-w-sm" />
          </>
        )}
      </div>
    </li>
  );
}

export function OnCallNowRowsSkeleton() {
  return (
    <ul aria-hidden="true">
      <OnCallShiftRow />
    </ul>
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
