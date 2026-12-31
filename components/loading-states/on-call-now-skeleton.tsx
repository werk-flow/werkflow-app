import { CalendarPlus, PhoneCall } from 'lucide-react';
import type { ReactNode } from 'react';

import { PERSONAL_ICON } from '@/components/shared/list-day';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { KindIcon } from '@/components/ui/kind-icon';
import { Skeleton } from '@/components/ui/skeleton';

// Apart from the week's skeletons, which the shell's organization switch
// loads on every page: the start page alone renders this one.

const title = 'Bereitschaft jetzt';
const note = 'Wer außerhalb der Arbeitszeit erreichbar ist.';

type OnCallLayout = { canPlan?: boolean; employeeDay?: boolean };

/** The employee already sees the details. Only the phone number is a link. */
export function OnCallNowSection({ canPlan, employeeDay, state }: OnCallLayout & { state: RegionState }) {
  if (employeeDay && !canPlan) {
    return (
      <section aria-label={title}>
        <SectionTitle
          as="h2"
          className="min-h-12 gap-3 border-t py-2.5 text-primary-text"
          icon={<PhoneCall className={PERSONAL_ICON} aria-hidden />}
        >
          <span className="text-sm leading-normal">{title}</span>
        </SectionTitle>
        <p className="mb-2.5 text-action text-muted-foreground">{note}</p>
        <RegionContent state={state} />
      </section>
    );
  }
  return (
    <Section
      title={title}
      note={note}
      {...(canPlan && {
        action: { label: 'Bereitschaft planen', icon: CalendarPlus, href: '/service/bereitschaft' },
      })}
      state={state}
    />
  );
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
export function OnCallNowSkeleton(layout: OnCallLayout) {
  return <OnCallNowSection {...layout} state={{ kind: 'loading', skeleton: <OnCallNowRowsSkeleton /> }} />;
}
