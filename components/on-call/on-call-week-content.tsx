'use client';

import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';

import { ServiceListCount } from '@/components/service/service-list-frame';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import {
  PageActionButton,
  PageActionUnavailable,
  usePageAction,
  usePageActionLoader,
} from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange, type SettleOnChange } from '@/hooks/use-settle-on-change';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { endOnCallShift } from '@/lib/on-call/actions';
import { shiftPhase } from '@/lib/on-call/rules';
import type { OnCallShift, OnCallWeekView } from '@/lib/on-call/types';
import { filterByQuery } from '@/lib/ui/search';
import { describeFailure } from '@werkflow/copy/action-messages';

import { OnCallHandoverDialog } from './on-call-handover-dialog';
import { OnCallHistoryPane, OnCallHistoryDialog } from './on-call-history-dialog';
import { memberNames, ON_CALL_FAILURE_MESSAGES, ON_CALL_SEARCH } from './on-call-labels';
import { OnCallShiftDialog } from './on-call-shift-dialog';
import { ShiftRow, type ShiftAction } from './on-call-shift-row';
import { WeekListFrame } from './on-call-week-frame';
import { OnCallWeekSwitch } from './on-call-week-switch';

type OpenDialog = ShiftAction | { kind: 'plan' } | { kind: 'handover' };

const NO_SHIFTS = { shifts: [], running: [], people: [] };
const inPage = () => undefined;

/**
 * „Bereitschaft planen“ stands in the list layout, above this week's read. A press while the week loads
 * opens the form with the next week that arrives; a failed first read ends the request. Leaving a loaded
 * week closes the form.
 */
function usePlanForm(failed: boolean) {
  const { open, setOpen } = usePageAction();
  usePageActionLoader(inPage, false);
  useEffect(() => {
    if (failed) setOpen(false);
    return () => setOpen(false);
  }, [failed, setOpen]);
  return { planning: open && !failed, closePlan: () => setOpen(false) };
}

/** A failed refresh keeps the last week that was read. Without one, only the week on screen is known. */
function useWeekRead(monday: string, week: OnCallWeekView | null) {
  const [last, keep] = useState(week);
  if (week && week !== last) keep(week);
  const read = week ?? last;
  const settle = useSettleOnChange(read);
  const { refresh, isPending } = useRouterRefresh();
  return {
    shown: read ?? { ...NO_SHIFTS, monday },
    failed: read === null,
    settle,
    freshness: { stale: read !== null && week === null, readRoute: async () => refresh(), isPending },
  };
}

type Freshness = ReturnType<typeof useWeekRead>['freshness'];

function WeekFreshness({ freshness, children }: { freshness: Freshness; children: ReactNode }) {
  return (
    <StaleRegion stale={freshness.stale} onRetry={freshness.readRoute} retryPending={freshness.isPending}>
      {children}
    </StaleRegion>
  );
}

/** A wide screen shows the history beside the rows while its shift is among them, a narrower one in a dialog. */
function useHistoryPane(dialog: OpenDialog | null, shifts: OnCallShift[], stale: boolean, close: () => void) {
  const wide = useMediaQuery('(min-width: 96rem)');
  if (dialog?.kind !== 'history' || !wide) return null;
  const { id, version } = dialog.shift;
  const shift = shifts.find((candidate) => candidate.id === id && candidate.version === version);
  if (!stale && shift) return { shift, restoreFocus: dialog.restoreFocus };
  close();
  return null;
}

/** The route keys this boundary by organization and requested week. A failed refresh keeps open forms. */
export function OnCallWeekContent({
  organizationId,
  monday,
  week,
}: {
  organizationId: string;
  /** The requested week, known also when its read failed. */
  monday: string;
  week: OnCallWeekView | null;
}) {
  const { shown, failed, settle, freshness } = useWeekRead(monday, week);
  const { stale } = freshness;
  const { planning, closePlan } = usePlanForm(failed);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);
  // The form replaces an open history, which would otherwise return as a dialog on a narrowed screen.
  if (planning && dialog) close();
  const [search, setSearch] = useState('');
  const now = useWallClockTick(60_000);
  const running = runningShifts(shown, now);
  const shifts = filterByQuery(shown.shifts, search, searchText);
  const pane = useHistoryPane(dialog, shifts, stale, close);
  const count = shown.shifts.length;
  return (
    <>
      {failed ? (
        <PageActionUnavailable />
      ) : (
        <ServiceListCount total={count} noun={count === 1 ? 'Schicht' : 'Schichten'} />
      )}
      <LiveRouteRefresh tables={['on_call_shifts', 'profile_signals', 'employee_records']} />
      <WeekFreshness freshness={freshness}>
        <WeekListFrame
          jump={
            <OnCallWeekSwitch
              monday={shown.monday}
              handover={running.length > 0 && <HandoverButton onOpen={setDialog} />}
            />
          }
          search={{
            ...ON_CALL_SEARCH,
            value: search,
            onChange: (value) => {
              setSearch(value);
              if (pane) close();
            },
          }}
          results={
            failed
              ? { kind: 'failed', message: 'Die Bereitschaft konnte nicht geladen werden' }
              : weekResults(count, shifts, pane?.shift, now, setDialog, () => setSearch(''))
          }
          // A portaled row menu escapes inert. Dismiss it when a refresh fails.
          resetKey={stale ? 'stale' : 'current'}
          detail={
            pane && (
              <OnCallHistoryPane
                shift={pane.shift}
                people={shown.people}
                onClose={() => {
                  pane.restoreFocus();
                  close();
                }}
              />
            )
          }
        />
      </WeekFreshness>
      <WeekDialogs
        dialog={planning ? { kind: 'plan' } : pane ? null : dialog}
        staleNotice={stale ? <WeekFreshness freshness={freshness}>{null}</WeekFreshness> : null}
        organizationId={organizationId}
        week={shown}
        settle={settle}
        now={now}
        running={running}
        onClose={planning ? closePlan : close}
      />
    </>
  );
}

const searchText = (shift: OnCallShift) => `${shift.label ?? ''} ${memberNames(shift.members)}`;

function HandoverButton({ onOpen }: { onOpen: (dialog: OpenDialog) => void }) {
  return (
    <Button variant="outline" onClick={() => onOpen({ kind: 'handover' })}>
      <ArrowLeftRight aria-hidden="true" />
      Übergeben
    </Button>
  );
}

function weekResults(
  count: number,
  shifts: OnCallShift[],
  selected: OnCallShift | undefined,
  now: number,
  onOpen: (action: ShiftAction) => void,
  reset: () => void,
): RegionState {
  if (count === 0)
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Bereitschaft in dieser Woche',
        reason: 'Für diese Woche ist niemand außerhalb der Arbeitszeit eingeteilt.',
        action: <PageActionButton variant="outline">Erste Bereitschaft planen</PageActionButton>,
      },
    };
  if (!shifts.length)
    return {
      kind: 'empty',
      empty: {
        title: 'Keine Bereitschaft gefunden',
        reason: 'In dieser Woche passt kein Name oder Bereich zu deiner Suche.',
        resetLabel: 'Suche zurücksetzen',
        onReset: reset,
      },
    };
  return {
    kind: 'ready',
    content: (
      <div className="divide-y">
        {shifts.map((shift) => (
          <ShiftRow key={shift.id} shift={shift} selected={selected === shift} now={now} onOpen={onOpen} />
        ))}
      </div>
    ),
  };
}

/** The loaded shifts that run at `now`, each once. */
function runningShifts(week: OnCallWeekView, now: number): OnCallShift[] {
  const byId = new Map([...week.running, ...week.shifts].map((shift) => [shift.id, shift]));
  return [...byId.values()].filter((shift) => shiftPhase(shift, new Date(now)) === 'running');
}

function WeekDialogs({
  dialog,
  staleNotice,
  organizationId,
  week,
  settle,
  now,
  running,
  onClose,
}: {
  dialog: OpenDialog | null;
  staleNotice: ReactElement | null;
  organizationId: string;
  week: OnCallWeekView;
  settle: SettleOnChange;
  now: number;
  running: OnCallShift[];
  onClose: () => void;
}): ReactElement | null {
  const { showBanner } = useBanner();
  // The confirmation shows the pending state; the hook makes the end a first-frame owner.
  const { run: endShift } = useServerAction(endOnCallShift);
  if (!dialog) return null;
  if (dialog.kind === 'plan' || dialog.kind === 'change')
    return (
      <OnCallShiftDialog
        organizationId={organizationId}
        shift={dialog.kind === 'change' ? dialog.shift : null}
        people={week.people}
        settle={settle}
        staleNotice={staleNotice}
        onClose={onClose}
      />
    );
  if (dialog.kind === 'handover')
    return (
      <OnCallHandoverDialog
        organizationId={organizationId}
        running={running}
        people={week.people}
        settle={settle}
        staleNotice={staleNotice}
        onClose={onClose}
      />
    );
  if (dialog.kind === 'history')
    return <OnCallHistoryDialog shift={dialog.shift} people={week.people} onClose={onClose} />;
  const { shift } = dialog;
  const runsNow = shiftPhase(shift, new Date(now)) === 'running';
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={runsNow ? 'Bereitschaft jetzt beenden?' : 'Bereitschaft absagen?'}
      description={
        runsNow
          ? 'Die Bereitschaft endet sofort. Ab dann hat niemand mehr aus dieser Bereitschaft Dienst.'
          : 'Die geplante Bereitschaft findet nicht statt. Sie bleibt im Verlauf sichtbar.'
      }
      confirmDisabled={Boolean(staleNotice)}
      confirmLabel={runsNow ? 'Jetzt beenden' : 'Absagen'}
      onConfirm={async () => {
        const since = settle.markChange();
        const result = await endShift({ organizationId, shiftId: shift.id, expectedVersion: shift.version });
        if (!result.success)
          return describeFailure(result, ON_CALL_FAILURE_MESSAGES, 'Die Bereitschaft wurde nicht beendet.');
        showBanner({
          variant: 'success',
          message: runsNow ? 'Bereitschaft beendet.' : 'Bereitschaft abgesagt.',
        });
        void settle(since);
        return null;
      }}
    >
      {staleNotice}
    </ConfirmActionDialog>
  );
}
