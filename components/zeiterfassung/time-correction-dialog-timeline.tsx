'use client';

import { useRef, type ReactNode } from 'react';
import { Coffee, Plus, Trash2 } from 'lucide-react';

import { ACTIVITY_OPTIONS, TimeActivityQualifierFields } from '@/components/time-activity-fields';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { TimeInput } from '@/components/ui/time-input';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { describeBreakShortfall } from '@/lib/time-corrections/break-warning';
import {
  MAX_TIMELINE_ROWS,
  type CorrectionTimelineRow,
  type TimelineRowErrors,
} from '@/lib/time-corrections/timeline';
import type { TimeSegmentKind } from '@/lib/time-tracking/types';
import { timelineFieldId, type CorrectionTimelineState } from './time-correction-dialog-timeline-state';

// The timeline of a forgotten day: its activities in order, each with its
// times, job and the details live capture asks for, and the warning when the
// statutory break is missing (lib/time-corrections/break-warning.ts).

const JOB_KINDS: readonly TimeSegmentKind[] = ['work', 'callout', 'travel'];

function TimelineJobField({
  row,
  number,
  subjectUserId,
  onChange,
}: {
  row: CorrectionTimelineRow;
  number: number;
  subjectUserId: string | undefined;
  onChange: (jobId: string | null) => void;
}) {
  // Open jobs of the whole organization, as every correction offers them;
  // the jobs of the person whose time is added stand out.
  const jobSearch = useJobEntityOptions(
    { kind: 'jobs', purpose: 'time-correction', ...(subjectUserId ? { subjectUserId } : {}) },
    row.jobId ? [row.jobId] : [],
  );
  return (
    <Field density="form" label="Auftrag">
      <SearchableSelect
        ariaLabel={`Auftrag der Tätigkeit ${number}`}
        options={[{ value: 'none', label: 'Ohne Auftrag' }, ...jobSearch.options]}
        value={row.jobId ?? 'none'}
        onChange={(value) => onChange(value === 'none' ? null : value)}
        onSearchChange={jobSearch.onSearchChange}
        loading={jobSearch.loading}
        loadFailure={jobSearch.loadFailure}
        onLoadMore={jobSearch.onLoadMore}
        searchPlaceholder="Auftrag suchen …"
        emptyMessage="Kein Auftrag gefunden"
      />
    </Field>
  );
}

/** Start and end of an activity stay side by side on every width, also while they wait. */
export const TIMELINE_TIMES_CLASS = 'grid grid-cols-2 gap-3 sm:gap-x-6';

function TimelineTimeFields({
  row,
  errors,
  onChange,
}: {
  row: CorrectionTimelineRow;
  errors: TimelineRowErrors;
  onChange: (patch: Partial<Pick<CorrectionTimelineRow, 'start' | 'end' | 'endsNextDay'>>) => void;
}) {
  // Only an end at or before the start can lie on the next day; the choice stays explicit.
  const offersNextDay = Boolean(row.start && row.end && row.end <= row.start);
  const nextDayId = `${timelineFieldId(row.key, 'end')}-next-day`;
  return (
    <div className="space-y-2">
      <div className={TIMELINE_TIMES_CLASS}>
        <Field
          density="form"
          label="Von"
          htmlFor={timelineFieldId(row.key, 'start')}
          required
          error={errors.start}
        >
          <TimeInput value={row.start} onChange={(start) => onChange({ start })} />
        </Field>
        <Field
          density="form"
          label="Bis"
          htmlFor={timelineFieldId(row.key, 'end')}
          required
          error={errors.end}
        >
          <TimeInput value={row.end} onChange={(end) => onChange({ end })} />
        </Field>
      </div>
      {offersNextDay ? (
        <label htmlFor={nextDayId} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
          <Checkbox
            id={nextDayId}
            checked={row.endsNextDay}
            onCheckedChange={(checked) => onChange({ endsNextDay: checked === true })}
          />
          Endet am nächsten Tag
        </label>
      ) : null}
    </div>
  );
}

export function TimelineRowHeader({ number, onRemove }: { number: number; onRemove: (() => void) | null }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2 md:min-h-9">
      <p className="text-action font-semibold">Tätigkeit {number}</p>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          label={`Tätigkeit ${number} entfernen`}
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </Button>
      )}
    </div>
  );
}

function InsertBreakButton({ onInsert }: { onInsert: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="justify-self-start"
      onClick={(event) => {
        // A short first part offers no further break, so the pressed button can leave: stay at its activity.
        event.currentTarget.closest('li')?.focus();
        onInsert();
      }}
    >
      <Coffee aria-hidden />
      Pause einfügen
    </Button>
  );
}

function TimelineRowFields({
  row,
  number,
  errors,
  timeline,
  subjectUserId,
  onRemove,
}: {
  row: CorrectionTimelineRow;
  number: number;
  errors: TimelineRowErrors;
  timeline: CorrectionTimelineState;
  subjectUserId: string | undefined;
  /** Null while it is the only activity. */
  onRemove: (() => void) | null;
}) {
  const update = (patch: Partial<Omit<CorrectionTimelineRow, 'key'>>) => timeline.updateRow(row.key, patch);
  return (
    <li tabIndex={-1} className="focus-control grid gap-4 py-4 first:pt-0">
      <TimelineRowHeader number={number} onRemove={onRemove} />
      <Field density="form" label="Art" htmlFor={timelineFieldId(row.key, 'kind')} error={errors.kind}>
        <Select
          value={row.kind}
          onValueChange={(value) => {
            const option = ACTIVITY_OPTIONS.find((candidate) => candidate.kind === value);
            if (option) update({ kind: option.kind });
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ACTIVITY_OPTIONS.map((option) => (
              <SelectItem key={option.kind} value={option.kind}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <TimelineTimeFields row={row} errors={errors} onChange={update} />
      {JOB_KINDS.includes(row.kind) ? (
        <TimelineJobField
          row={row}
          number={number}
          subjectUserId={subjectUserId}
          onChange={(jobId) => update({ jobId })}
        />
      ) : null}
      <TimeActivityQualifierFields
        density="form"
        idPrefix={`correction-timeline-${row.key}-`}
        kind={row.kind}
        internalType={row.internalType}
        onInternalTypeChange={(internalType) => update({ internalType })}
        travelRoute={row.travelRoute}
        onTravelRouteChange={(travelRoute) => update({ travelRoute })}
        travelRole={row.travelRole}
        onTravelRoleChange={(travelRole) => update({ travelRole })}
        standbyContext={row.standbyContext}
        onStandbyContextChange={(standbyContext) => update({ standbyContext })}
      />
      {timeline.canInsertBreak(row.key) && (
        <InsertBreakButton onInsert={() => timeline.insertBreak(row.key)} />
      )}
    </li>
  );
}

/** The day's activities under their heading, also while they wait. */
export function CorrectionTimelineFrame({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <section className="grid gap-3" aria-labelledby="correction-timeline-heading" aria-busy={busy}>
      <div className="flex items-center gap-2">
        <SectionTitle id="correction-timeline-heading" className="text-foreground">
          Ablauf des Tages
        </SectionTitle>
        {/* Beside the title, so the activities keep their place when the planned visits answer. */}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            <span className="max-md:sr-only">Geplante Einsätze werden geladen …</span>
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

export function CorrectionTimelineFields({
  timeline,
  showErrors,
  subjectUserId,
}: {
  timeline: CorrectionTimelineState;
  /** „Speichern“ was pressed: each row shows its errors. */
  showErrors: boolean;
  /** The person whose time is added; the job pickers mark their jobs. The caller when absent. */
  subjectUserId?: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  return (
    <CorrectionTimelineFrame busy={timeline.loadingVisits}>
      {timeline.visitsNotice === 'failed' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <p>Die geplanten Einsätze konnten nicht geladen werden.</p>
          <Button type="button" variant="outline" size="sm" onClick={timeline.retryVisits}>
            Erneut versuchen
          </Button>
        </div>
      ) : null}
      {timeline.visitsNotice === 'overflow' ? (
        <p className="text-sm text-muted-foreground">
          An dem Tag sind mehr Einsätze geplant, als ein Nachtrag fasst. Trag die Tätigkeiten selbst ein.
        </p>
      ) : null}
      <ol ref={list} tabIndex={-1} className="focus-control divide-y">
        {timeline.rows.map((row, index) => (
          <TimelineRowFields
            key={row.key}
            row={row}
            number={index + 1}
            errors={(showErrors ? timeline.errors[index] : undefined) ?? {}}
            timeline={timeline}
            subjectUserId={subjectUserId}
            onRemove={
              timeline.rows.length > 1
                ? () => {
                    // The pressed button leaves with its activity.
                    list.current?.focus();
                    timeline.removeRow(row.key);
                  }
                : null
            }
          />
        ))}
      </ol>
      {timeline.canAddRow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => {
            // The last possible activity takes the pressed button away: go on at the one before it.
            const last = list.current?.lastElementChild;
            if (timeline.rows.length + 1 >= MAX_TIMELINE_ROWS && last instanceof HTMLElement) last.focus();
            timeline.addRow();
          }}
        >
          <Plus aria-hidden />
          Tätigkeit hinzufügen
        </Button>
      ) : null}
      {timeline.shortfall ? (
        <p role="status">
          <Marker name="review" wrap>
            {describeBreakShortfall(timeline.shortfall)}
          </Marker>
        </p>
      ) : null}
    </CorrectionTimelineFrame>
  );
}
