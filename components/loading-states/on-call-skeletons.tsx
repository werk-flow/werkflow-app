'use client';

import { ON_CALL_SEARCH } from '@/components/on-call/on-call-labels';
import { SHIFT_COUNT_SKELETON, ShiftRowSkeleton } from '@/components/on-call/on-call-week-frame';
import { OnCallWeekSwitch } from '@/components/on-call/on-call-week-switch';
import { serviceSwitchSkeleton } from '@/components/service/service-list-frame';
import { ON_CALL_ACTION } from '@/components/service/service-navigation';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { PageHeaderActions } from '@/components/shared/page-action';

export function OnCallWeekSkeleton() {
  return (
    <>
      <PageHeaderActions>{SHIFT_COUNT_SKELETON}</PageHeaderActions>
      <ListContentFrame
        jump={<OnCallWeekSwitch monday={null} />}
        search={{ ...ON_CALL_SEARCH, loading: true }}
        results={{
          kind: 'loading',
          skeleton: (
            <>
              <span role="status" className="sr-only">
                Bereitschaft wird geladen.
              </span>
              <div className="divide-y">
                <ShiftRowSkeleton />
                <ShiftRowSkeleton />
                <ShiftRowSkeleton />
              </div>
            </>
          ),
        }}
      />
    </>
  );
}

export const OnCallWeekSwitchSkeleton = serviceSwitchSkeleton(ON_CALL_ACTION, OnCallWeekSkeleton);
