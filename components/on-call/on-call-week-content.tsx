'use client';

import { useState, type ReactElement } from 'react';
import { ArrowLeftRight } from 'lucide-react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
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
import { ON_CALL_FAILURE_MESSAGES, memberNames } from './on-call-labels';
import { OnCallShiftDialog } from './on-call-shift-dialog';
import { ShiftRow, type ShiftAction } from './on-call-shift-row';
import { OnCallWeekFrame } from './on-call-week-frame';
import { OnCallWeekSwitch } from './on-call-week-switch';

type OpenDialog = ShiftAction | { kind: 'plan' } | { kind: 'handover' };

type WeekProps = { organizationId: string; week: OnCallWeekView };

/** The route keys this boundary by organization and requested week. A failed refresh keeps open forms. */
export function OnCallWeekContent({
  organizationId,
  week,
}: {
  organizationId: string;
  week: OnCallWeekView | null;
}) {
  const [last, keep] = useState(week);
  if (week && week !== last) keep(week);
  const shown = week ?? last;
  if (!shown)
    return (
      <OnCallWeekFrame>
        <RegionLoadError title="Die Bereitschaft konnte nicht geladen werden" />
      </OnCallWeekFrame>
    );
  return <WeekView organizationId={organizationId} week={shown} stale={!week} />;
}

function WeekView({ organizationId, week, stale }: WeekProps & { stale: boolean }) {
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [search, setSearch] = useState('');
  const settle = useSettleOnChange(week);
  const now = useWallClockTick(60_000);
  const { refresh, isPending } = useRouterRefresh();
  const freshness = { stale, onRetry: async () => refresh(), retryPending: isPending };
  const wide = useMediaQuery('(min-width: 96rem)');
  const running = runningShifts(week, now);
  const handover = running.length > 0 && (
    <Button variant="outline" disabled={stale} onClick={() => setDialog({ kind: 'handover' })}>
      <ArrowLeftRight aria-hidden="true" />
      Übergeben
    </Button>
  );
  const shifts = filterByQuery(
    week.shifts,
    search,
    (shift) => `${shift.label ?? ''} ${memberNames(shift.members)}`,
  );
  const plan = () => setDialog({ kind: 'plan' });
  const close = () => setDialog(null);
  const history = dialog?.kind === 'history' && wide ? dialog : null;
  const selected =
    history &&
    shifts.find((shift) => shift.id === history.shift.id && shift.version === history.shift.version);
  if (history && (stale || !selected)) close();
  const count = week.shifts.length;
  return (
    <OnCallWeekFrame onPlan={stale ? undefined : plan} handover={handover}>
      <LiveRouteRefresh tables={['on_call_shifts', 'profile_signals', 'employee_records']} />
      <StaleRegion {...freshness}>
        <ListContentFrame
          jump={<OnCallWeekSwitch monday={week.monday} handover={handover} />}
          search={{
            label: 'Suchen',
            placeholder: 'Name oder Bereich …',
            value: search,
            onChange: (value) => {
              setSearch(value);
              if (history) close();
            },
          }}
          count={
            count > 0 ? (
              <span role="status" aria-label="Eintragsanzahl" className="text-xs tabular-nums">
                {count === 1 ? '1 Schicht' : `${count} Schichten`}
              </span>
            ) : null
          }
          results={weekResults(count, shifts, selected, now, setDialog, () => setSearch(''))}
          // A portaled row menu escapes inert. Dismiss it when a refresh fails.
          resetKey={stale ? 'stale' : 'current'}
          {...(history &&
            selected && {
              detail: (
                <OnCallHistoryPane
                  shift={selected}
                  people={week.people}
                  onClose={() => {
                    history.restoreFocus();
                    close();
                  }}
                />
              ),
            })}
        />
      </StaleRegion>
      <WeekDialogs
        dialog={history ? null : dialog}
        staleNotice={stale ? <StaleRegion {...freshness}>{null}</StaleRegion> : null}
        organizationId={organizationId}
        week={week}
        settle={settle}
        now={now}
        running={running}
        onClose={close}
      />
    </OnCallWeekFrame>
  );
}

function weekResults(
  count: number,
  shifts: OnCallShift[],
  selected: OnCallShift | null | undefined,
  now: number,
  onOpen: (action: OpenDialog) => void,
  reset: () => void,
): RegionState {
  if (count === 0)
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Bereitschaft in dieser Woche',
        reason: 'Für diese Woche ist niemand außerhalb der Arbeitszeit eingeteilt.',
        action: (
          <Button variant="outline" onClick={() => onOpen({ kind: 'plan' })}>
            Erste Bereitschaft planen
          </Button>
        ),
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
  const shared = { organizationId, people: week.people, settle, onClose, staleNotice };
  if (dialog.kind === 'plan' || dialog.kind === 'change')
    return <OnCallShiftDialog {...shared} shift={dialog.kind === 'change' ? dialog.shift : null} />;
  if (dialog.kind === 'handover') return <OnCallHandoverDialog {...shared} running={running} />;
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
