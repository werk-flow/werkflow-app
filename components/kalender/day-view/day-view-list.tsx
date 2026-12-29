'use client';

import { SectionTitle } from '@/components/shared/section-title';
import { dayBlockPending } from '@/lib/calendar/day-block-pending';
import { PlainButton } from '@/components/ui/plain-button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { isStartedOccurrence } from '@/lib/calendar/board';
import { dayRowLabel } from '@/lib/calendar/day-row-status';
import { formatMinutesOfDay } from '@/lib/calendar/drag-math';
import { employeeDayLabel } from '@/lib/calendar/header-labels';
import {
  createSessionFromCalendarBlock,
  shownActivityKind,
  timeBlockFocusKey,
} from '@/lib/time-tracking/calendar-blocks';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import {
  TIME_ACTIVITY_LABELS,
  type EntryChangeRequestMap,
  type InteractiveCalendarSession,
} from '@/lib/time-tracking/types';
import type { CalendarSurfaceActions } from '../board/types';
import type { CalendarJob } from '@/lib/jobs/types';
import { useBoardAbsences } from '../board-absences-context';
import { CalendarCard, unavailableAssigneeWarnings } from '../surface/calendar-card';
import { useClock } from '../surface/use-now-tick';
import type { DayRow, DayRowItem } from '@/lib/calendar/day-rows';
import { figureClass } from '@/components/ui/figure';

/** A recorded block in the phone's list: activity, span, its segments and what still waits. */
function dayListBlock(
  item: Extract<DayRowItem, { kind: 'block' }>,
  changeRequestMap: EntryChangeRequestMap,
  onOpen: () => void,
): React.JSX.Element {
  const { block, segments } = item;
  const pending = dayBlockPending(block, changeRequestMap);
  const details =
    segments.length > 1
      ? segments
          .map(
            (segment) =>
              `${segment.type === 'break' ? 'Pause' : 'Arbeitszeit'} ${formatMinutesOfDay(segment.startMinutes)}–${formatMinutesOfDay(segment.endMinutes)}`,
          )
          .join(' · ')
      : null;
  return (
    <ListRow
      key={item.key}
      variant="record"
      interactive
      asChild
      className="block rounded-sm border-y border-calendar-grid px-2 py-1"
    >
      <PlainButton
        type="button"
        data-focus-key={timeBlockFocusKey(block)}
        className="min-h-11 w-full text-left"
        onClick={onOpen}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">
            {TIME_ACTIVITY_LABELS[shownActivityKind(block, segments)]}
          </span>
          <span className={figureClass('row', 'text-muted-foreground')}>
            {formatMinutesOfDay(item.startMinutes)}–
            {block.isOpen ? 'jetzt' : formatMinutesOfDay(item.endMinutes)}
          </span>
        </span>
        {(pending || details) && (
          <span className="flex gap-2 text-xs">
            {pending && <span className="shrink-0 text-warning-text">{pending.label}</span>}
            {details && (
              <span className="truncate tabular-nums text-muted-foreground" title={details}>
                {details}
              </span>
            )}
          </span>
        )}
      </PlainButton>
    </ListRow>
  );
}

/** Only hidden layers have an action to reveal them. */
export type HiddenDayLayers = Partial<Record<DayRowItem['kind'], () => void>>;

function emptyDay(row: DayRow, context: string | null, hidden: HiddenDayLayers) {
  const layers: Array<{ label: string; show: () => void }> = [];
  if (hidden.job && (row.untimed.length || row.items.some((item) => item.kind === 'job')))
    layers.push({ label: 'Termine', show: hidden.job });
  if (hidden.block && row.items.some((item) => item.kind === 'block'))
    layers.push({ label: 'Arbeitszeiten', show: hidden.block });
  if (layers.length)
    return (
      <EmptyState
        title="Keine Einträge gefunden"
        reason={`${layers.map((layer) => layer.label).join(' und ')} ausgeblendet`}
        onReset={() => layers.forEach((layer) => layer.show())}
      />
    );
  return (
    <EmptyState
      size="compact"
      className="min-h-11"
      title="Keine Einträge für diesen Tag."
      reason={context ? '' : 'Der Tag ist frei.'}
      done
    />
  );
}

function NoPeople({ onReset }: { onReset: () => void }): React.JSX.Element {
  return (
    <EmptyState
      size="compact"
      title="Keine Mitarbeiter für diese Auswahl."
      reason="Zu Filtern und Suche passt keine Person."
      onReset={onReset}
    />
  );
}

function dayNote(status: string | null, personalDate: string | null, header: string | null) {
  const label = personalDate
    ? employeeDayLabel(personalDate, header, status)
    : status === header
      ? null
      : status;
  return label && <p className="text-sm text-muted-foreground">{label}</p>;
}

/** The day on a phone: one section per person with the untimed visits first, then the day in time order. */
export function DayViewList({
  dateIso,
  headerLabel,
  rows,
  nowTick,
  actions,
  organizationSettings,
  changeRequestMap,
  onSessionClick,
  onResetFilters,
  hiddenLayers = {},
}: {
  dateIso: string;
  headerLabel: string | null;
  rows: DayRow[];
  nowTick: number;
  actions: CalendarSurfaceActions;
  organizationSettings: OrganizationTimeTrackingSettings;
  changeRequestMap: EntryChangeRequestMap;
  onSessionClick: (session: InteractiveCalendarSession) => void;
  onResetFilters: () => void;
  hiddenLayers?: HiddenDayLayers | undefined;
}): React.JSX.Element {
  const clock = useClock();
  const { people } = useBoardAbsences();
  const personalDate = !actions.isManager && rows.length === 1 ? dateIso : null;
  const visit = (job: CalendarJob, model: DayRow['model']) => (
    <CalendarCard
      key={job.id}
      job={job}
      size="board"
      {...unavailableAssigneeWarnings(job, people)}
      locked={isStartedOccurrence(job, nowTick)}
      className="min-h-11 w-full"
      onOpen={(element) => actions.onOpenCard(job, element, model.row)}
    />
  );
  return (
    <div data-day-view={dateIso} data-layout="list" aria-label="Tageskalender" className="px-4">
      {!personalDate && headerLabel && <p className="py-2 text-sm text-muted-foreground">{headerLabel}</p>}
      {rows.map((row) => {
        const { model, boardDay } = row;
        const status = dayRowLabel(boardDay);
        const untimed = hiddenLayers.job ? [] : row.untimed;
        const items = row.items.filter((item) => !hiddenLayers[item.kind]);
        return (
          <section
            key={model.key}
            aria-label={model.name}
            className="space-y-2 border-b border-calendar-grid py-3 last:border-b-0"
          >
            {actions.isManager && (
              <SectionTitle as="h2" className="wrap-anywhere text-foreground">
                {model.name}
              </SectionTitle>
            )}
            {dayNote(status, personalDate, headerLabel)}
            {untimed.map((job) => visit(job, model))}
            {items
              .sort((left, right) => left.startMinutes - right.startMinutes)
              .map((item) =>
                item.kind === 'job'
                  ? visit(item.job, model)
                  : dayListBlock(item, changeRequestMap, () =>
                      onSessionClick(
                        createSessionFromCalendarBlock(item.block, new Date(clock()), organizationSettings),
                      ),
                    ),
              )}
            {items.length === 0 && untimed.length === 0 && emptyDay(row, headerLabel || status, hiddenLayers)}
          </section>
        );
      })}
      {rows.length === 0 && <NoPeople onReset={onResetFilters} />}
    </div>
  );
}
