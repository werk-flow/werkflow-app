'use client';

import { LoadingField } from '@/components/loading-states/loading-field';
import { Plus } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { DatePicker } from '@/components/ui/date-picker';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import type { SplitInterval } from '@/lib/time-corrections/entry-source';
import { TIME_CORRECTION_KIND_LABELS, type TimeCorrectionKind } from '@/lib/time-corrections/types';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import { Constants } from '@werkflow/database-types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { formatBerlin, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import {
  CorrectionTimelineFields,
  CorrectionTimelineFrame,
  LoadingVisits,
  TIMELINE_TIMES_CLASS,
  TimelineRowHeader,
} from './time-correction-dialog-timeline';
import { EntryFact, EntryFacts } from './entry-facts';
import type { TimeCorrectionDialogForm } from './use-time-correction-dialog';

const SOURCE_KINDS: TimeCorrectionKind[] = [
  'edit',
  'delete',
  'split',
  'reclassify',
  'reallocate',
  'reassign',
];

const ACTIVITY_OPTIONS: Array<{ value: TimeSegmentKind; label: string }> = [
  { value: 'work', label: 'Arbeit' },
  { value: 'travel', label: 'Fahrt' },
  { value: 'break', label: 'Pause' },
  { value: 'standby', label: 'Bereitschaft' },
  { value: 'callout', label: 'Notdienst' },
  { value: 'internal_activity', label: 'Interne Tätigkeit' },
];

type TimeCorrectionDialogFieldsProps = {
  entry: TimeEntry | undefined;
  /** The whole activity of the entry, which a split divides. */
  interval: SplitInterval | null | undefined;
  form: TimeCorrectionDialogForm;
  /** False for a boundary corrected on its own and for added time: there is one kind, so none is chosen. */
  choosesKind: boolean;
};

/**
 * Whose time the correction changes. Only Admin and Büro correct other
 * people's time; everyone else corrects their own and sees no person field.
 */
function TimeCorrectionPersonFields({
  entry,
  form,
  canChoosePerson,
}: Pick<TimeCorrectionDialogFieldsProps, 'entry' | 'form'> & { canChoosePerson: boolean }) {
  const {
    options,
    kind,
    fieldErrors,
    subjectEmployeeRecordId,
    setSubjectEmployeeRecordId,
    targetEmployeeRecordId,
    setTargetEmployeeRecordId,
  } = form;
  const peopleOptions =
    options?.people.map((person) => ({
      value: person.employeeRecordId,
      label: person.name,
    })) ?? [];

  return (
    <>
      {!entry && canChoosePerson ? (
        <Field
          density="form"
          label="Person"
          htmlFor="time-correction-person"
          required
          error={fieldErrors.person}
        >
          <SearchableSelect
            ariaLabel="Person für Zeitkorrektur"
            options={peopleOptions}
            value={subjectEmployeeRecordId}
            onChange={setSubjectEmployeeRecordId}
            searchPlaceholder="Person suchen …"
            emptyMessage="Keine Person gefunden"
          />
        </Field>
      ) : null}

      {kind === 'reassign' ? (
        <Field density="form" label="Neue Person" htmlFor="time-correction-target-person" required>
          <SearchableSelect
            ariaLabel="Neue Person für Zeiteintrag"
            options={peopleOptions}
            value={targetEmployeeRecordId}
            onChange={setTargetEmployeeRecordId}
            searchPlaceholder="Person suchen …"
            emptyMessage="Keine Person gefunden"
          />
        </Field>
      ) : null}
    </>
  );
}

const newTimeLabel = (kind: TimeCorrectionKind) => (kind === 'edit' ? 'Neue Zeit' : 'Beginn');

/** A split divides the recorded time: its start and end stand as facts, and „Zeit ändern“ moves them. */
function SplitTimeFields({ form, interval }: { form: TimeCorrectionDialogForm; interval: SplitInterval }) {
  return (
    <>
      <EntryFacts>
        <EntryFact label="Beginn">{formatBerlin(interval.start.timestamp, 'shortDateTime')}</EntryFact>
        <EntryFact label="Ende">{formatBerlin(interval.end.timestamp, 'shortDateTime')}</EntryFact>
      </EntryFacts>
      <Field
        density="form"
        label="Trennzeit"
        htmlFor="time-correction-split-date"
        required
        error={form.fieldErrors.splitAt}
      >
        <DateTimeField value={form.splitAt} onChange={form.setSplitAt} idPrefix="time-correction-split" />
      </Field>
    </>
  );
}

function TimeCorrectionTimeFields({
  form,
  interval,
}: Pick<TimeCorrectionDialogFieldsProps, 'form' | 'interval'>) {
  const { kind, startAt, setStartAt, fieldErrors } = form;
  if (kind === 'delete') return null;
  if (kind === 'split' && interval) return <SplitTimeFields form={form} interval={interval} />;
  return (
    <Field
      density="form"
      label={newTimeLabel(kind)}
      htmlFor="time-correction-start-date"
      required
      error={fieldErrors.startAt}
    >
      <DateTimeField value={startAt} onChange={setStartAt} idPrefix="time-correction-start" />
    </Field>
  );
}

/** Added time: the day, then what happened that day, activity by activity. */
function AddedTimeFields({
  form,
  subjectUserId,
}: {
  form: TimeCorrectionDialogForm;
  subjectUserId: string | undefined;
}) {
  const { dateIso, setDateIso, fieldErrors, timeline, showTimelineErrors } = form;
  return (
    <>
      <Field density="form" label="Datum" htmlFor="time-correction-date" required error={fieldErrors.date}>
        <DatePicker
          ariaLabel="Datum"
          value={parseIsoLocalDate(dateIso)}
          onChange={(date) => setDateIso(date ? toLocalDateString(date) : '')}
          placeholder="Datum wählen"
        />
      </Field>
      <CorrectionTimelineFields
        timeline={timeline}
        showErrors={showTimelineErrors}
        {...(subjectUserId ? { subjectUserId } : {})}
      />
    </>
  );
}

/** The date and time controls while they wait, in the same container steps as `DateTimeField`. */
function LoadingDateTime({ label }: { label: string }) {
  return (
    <LoadingField label={label}>
      <div className="@container">
        <div className="grid grid-cols-1 gap-2 @[20rem]:grid-cols-[1fr_auto]">
          <Skeleton className="h-11 md:h-9" />
          <Skeleton className="h-11 @[20rem]:w-28 md:h-9" />
        </div>
      </div>
    </LoadingField>
  );
}

/** The fields the opened form asks for, so nothing moves when their choices arrive. */
export function TimeCorrectionLoadingFields({
  addsTime,
  choosesKind,
  isOffice,
}: {
  addsTime: boolean;
  choosesKind: boolean;
  isOffice: boolean;
}) {
  return (
    <>
      {!addsTime && (
        <span role="status" className="sr-only">
          Daten werden geladen.
        </span>
      )}
      {choosesKind && <LoadingField label="Korrektur" />}
      {addsTime ? (
        <>
          {isOffice && <LoadingField label="Person" />}
          <LoadingField label="Datum" />
          <CorrectionTimelineFrame>
            <LoadingVisits />
            <div className="grid gap-4 pb-4">
              <TimelineRowHeader number={1} onRemove={null} />
              <LoadingField label="Art" />
              <div className={TIMELINE_TIMES_CLASS}>
                <LoadingField label="Von" />
                <LoadingField label="Bis" />
              </div>
              <LoadingField label="Auftrag" />
            </div>
            <ButtonSkeleton variant="outline" size="sm" className="justify-self-start">
              <Plus className="size-4" />
              Tätigkeit hinzufügen
            </ButtonSkeleton>
          </CorrectionTimelineFrame>
        </>
      ) : (
        <LoadingDateTime label={newTimeLabel('edit')} />
      )}
      <LoadingField label="Grund">
        <Skeleton className="min-h-22 md:min-h-18.5" />
      </LoadingField>
    </>
  );
}

function TimeCorrectionActivityField({
  activityKind,
  setActivityKind,
  allowBreak,
}: Pick<TimeCorrectionDialogForm, 'activityKind' | 'setActivityKind' | 'allowBreak'>) {
  return (
    <Field density="form" label="Neue Tätigkeit">
      <Select
        value={activityKind}
        onValueChange={(value) =>
          setActivityKind(constrainedValue(Constants.public.Enums.time_segment_kind, value, 'activity kind'))
        }
      >
        <SelectTrigger aria-label="Neue Tätigkeit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ACTIVITY_OPTIONS.filter((option) => allowBreak || option.value !== 'break').map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function TimeCorrectionJobField({
  subjectUserId,
  jobId,
  setJobId,
}: Pick<TimeCorrectionDialogForm, 'jobId' | 'setJobId'> & { subjectUserId: string | undefined }) {
  // Open jobs of the whole organization, searched on the server once the field
  // shows; „Ohne Auftrag“ stays first. The jobs of the entry's person stand out.
  const jobSearch = useJobEntityOptions(
    { kind: 'jobs', purpose: 'time-correction', ...(subjectUserId ? { subjectUserId } : {}) },
    jobId && jobId !== 'none' ? [jobId] : [],
  );
  return (
    <Field density="form" label="Auftrag">
      <SearchableSelect
        ariaLabel="Auftrag für Zeitkorrektur"
        options={[{ value: 'none', label: 'Ohne Auftrag' }, ...jobSearch.options]}
        value={jobId}
        onChange={setJobId}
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

/** What a correction of an entry changes. */
function TimeCorrectionKindField({
  kind,
  setKind,
  canChooseKind,
}: Pick<TimeCorrectionDialogForm, 'kind' | 'setKind' | 'canChooseKind'>) {
  return (
    <Field density="form" label="Korrektur">
      <Select
        value={kind}
        onValueChange={(value) =>
          setKind(constrainedValue(Constants.public.Enums.time_correction_kind, value, 'correction kind'))
        }
      >
        <SelectTrigger aria-label="Art der Zeitkorrektur">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SOURCE_KINDS.filter(canChooseKind).map((value) => (
            <SelectItem key={value} value={value}>
              {TIME_CORRECTION_KIND_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function TimeCorrectionDialogFields({
  entry,
  interval,
  form,
  choosesKind,
}: TimeCorrectionDialogFieldsProps) {
  const { options, kind, subjectEmployeeRecordId } = form;
  // The person whose time the correction changes: the job pickers mark their jobs.
  const subjectUserId = options?.people.find(
    (person) => person.employeeRecordId === subjectEmployeeRecordId,
  )?.userId;
  return (
    <>
      {choosesKind && (
        <TimeCorrectionKindField kind={kind} setKind={form.setKind} canChooseKind={form.canChooseKind} />
      )}
      <TimeCorrectionPersonFields entry={entry} form={form} canChoosePerson={form.isOffice} />
      {entry ? (
        <TimeCorrectionTimeFields form={form} interval={interval} />
      ) : (
        <AddedTimeFields form={form} subjectUserId={subjectUserId} />
      )}
      {kind === 'reclassify' && (
        <TimeCorrectionActivityField
          allowBreak={form.allowBreak}
          activityKind={form.activityKind}
          setActivityKind={form.setActivityKind}
        />
      )}
      {kind === 'reallocate' && (
        <TimeCorrectionJobField subjectUserId={subjectUserId} jobId={form.jobId} setJobId={form.setJobId} />
      )}
      <Field
        density="form"
        label="Grund"
        htmlFor="time-correction-reason"
        required
        error={form.fieldErrors.reason}
      >
        <Textarea
          value={form.reason}
          onChange={(event) => form.setReason(event.target.value)}
          placeholder="Was soll korrigiert werden?"
          maxLength={2000}
        />
      </Field>
    </>
  );
}
