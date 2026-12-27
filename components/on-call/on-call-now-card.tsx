'use client';

import { KindIcon } from '@/components/ui/kind-icon';
import { memo, useEffect, useState, type ReactElement } from 'react';
import { Phone } from 'lucide-react';

import { OnCallNowRowsSkeleton, onCallNowHeading } from '@/components/loading-states/on-call-now-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { Section, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import { isOnCallAt, nextShiftChange, shiftPhase } from '@/lib/on-call/rules';
import type { OnCallOverview, OnCallShift } from '@/lib/on-call/types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { phoneHref } from '@/lib/ui/contact-links';
import { cn } from '@/lib/utils';

import { shiftSpanLabel } from './on-call-labels';

/**
 * „Bereitschaft jetzt“ for every member of the active organization. The card
 * reads on mount and on every change of a shift or a person, over GET and
 * outside the dashboard's server render: the clock actions render the
 * dashboard again, and none of them changes who is on call.
 */
export function OnCallNowCard(): ReactElement | null {
  const { activeOrg } = useOrganization();
  if (!activeOrg) return null;
  return (
    <OnCallNow
      key={activeOrg.orgId}
      organizationId={activeOrg.orgId}
      canPlan={canDoOfficeWork(activeOrg.role)}
    />
  );
}

function OnCallNow({
  organizationId,
  canPlan,
}: {
  organizationId: string;
  /** Admin and Büro get the way to the planning. */
  canPlan: boolean;
}): ReactElement {
  const live = useLiveView<OnCallOverview>({
    tables: ['on_call_shifts', 'profile_signals', 'employee_records'],
    read: async ({ signal }) => {
      const result = await readInBackground('on-call-overview', { organizationId }, signal);
      return result.success ? { ok: true, data: result.overview } : { ok: false, error: result.error };
    },
  });
  // The heading stands from the first frame; only the region under it waits, fails or goes stale.
  const state: RegionState = live.data
    ? {
        kind: 'ready',
        // A failed refresh keeps the last names and numbers visible, marked stale with a retry.
        content: (
          <StaleRegion stale={live.isStale} onRetry={live.replace}>
            <OnCallNowContent overview={live.data} />
          </StaleRegion>
        ),
      }
    : live.isLoading
      ? { kind: 'loading', skeleton: <OnCallNowRowsSkeleton /> }
      : // A first read that failed leaves no data and no stale mark: the section shows the failure, never a lasting skeleton.
        { kind: 'failed', message: 'Die Bereitschaft konnte nicht geladen werden', retry: live.replace };
  return <Section {...onCallNowHeading(canPlan)} state={state} />;
}

/** setTimeout holds at most 2^31 - 1 ms; a later change waits in steps. */
const LONGEST_WAIT_MS = 2_147_483_647;

/**
 * The instant the card shows, renewed when a shown shift starts or ends. Who
 * is on call changes only there, so the card renders no minute tick: a field
 * worker's dashboard stays still while the clock runs.
 */
function useNowUntilShiftsChange(overview: OnCallOverview): number {
  const [now, setNow] = useState(() => Date.now());
  const next = nextShiftChange([...overview.shifts, ...overview.ownNext], new Date(now));
  useEffect(() => {
    if (next === null) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(Math.max(next - Date.now(), 0), LONGEST_WAIT_MS),
    );
    return () => window.clearTimeout(timer);
  }, [next, now]);
  return now;
}

/**
 * Who is on call now with phone and handover note, and the caller's own coming
 * shifts. Memoized: the live view re-renders its shell whenever a sheet opens
 * or closes, as around every clock action, while the shown shifts stay the same.
 */
const OnCallNowContent = memo(function OnCallNowContent({
  overview,
}: {
  overview: OnCallOverview;
}): ReactElement {
  const now = new Date(useNowUntilShiftsChange(overview));
  const current = overview.shifts.filter((shift) => isOnCallAt(shift, now));
  const own = overview.ownNext.filter((shift) => shiftPhase(shift, now) === 'planned');
  return (
    <div className="space-y-4">
      {current.length === 0 ? (
        <p className="text-sm text-muted-foreground">Gerade hat niemand Bereitschaft.</p>
      ) : (
        <ul className="divide-y">
          {current.map((shift) => (
            <CurrentShift key={shift.id} shift={shift} />
          ))}
        </ul>
      )}
      {/* Hidden while empty: the section names who is on call now, whoever reads it. */}
      {own.length > 0 && (
        <div className="space-y-1">
          <SectionTitle fact>Deine nächste Bereitschaft</SectionTitle>
          <ul className="space-y-1 text-sm">
            {own.map((shift) => (
              <li key={shift.id} className="tabular-nums wrap-anywhere">
                {shiftSpanLabel(shift)}
                {shift.label ? ` · ${shift.label}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});

/** Who to call first, then the shift and what its people have to know. */
function CurrentShift({ shift }: { shift: OnCallShift }): ReactElement {
  return (
    <li className="flex gap-3 py-2">
      <div className="flex h-11 items-center">
        <KindIcon kind="onCall" />
      </div>
      <div className="min-w-0 flex-1">
        <ul>
          {shift.members.map((member) => (
            <li
              key={member.employeeRecordId}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-3"
            >
              <span className="text-sm font-semibold wrap-anywhere">{member.name}</span>
              {member.phone ? (
                <a
                  href={phoneHref(member.phone)}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-primary-text tabular-nums hover:underline focus-control',
                    PRESS_FEEDBACK_CLASS,
                  )}
                >
                  <Phone className="size-4" aria-hidden="true" />
                  {member.phone}
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">Telefonnummer fehlt</span>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground tabular-nums wrap-anywhere">
          {shift.label ? `${shift.label} · ` : ''}
          {shiftSpanLabel(shift)}
        </p>
        {shift.handoverNote && (
          <p className="mt-2 whitespace-pre-line text-sm wrap-anywhere">{shift.handoverNote}</p>
        )}
      </div>
    </li>
  );
}
