'use client';

import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { EntryFact, EntryFacts } from '@/components/zeiterfassung/entry-facts';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { TimeEntry, WorkSession } from '@/lib/time-tracking/types';
import { CHANGES_BY_CORRECTION_ONLY } from '@/lib/time-tracking/validation-messages';
import { EntryDetailsBreakFields, EntryDetailsBreakRows } from './entry-details-break';
import { formatDateTime, getEntryLabel, getEntryStatus, MANUAL_ENTRY_NOTE } from './entry-details-labels';
import { EntryDetailsSummary } from './entry-details-summary';
import { EntryDetailsTimeField } from './entry-details-time-field';
import type { EditableBreak } from './entry-details-timeline';
import type { EntryDetailsDisplayedBreaks } from './use-entry-details-displayed-breaks';
import type { EntryDetailsDraft } from './use-entry-details-draft';
import { ENTRY_DETAILS_FOCUS } from './use-entry-details-focus';
import type { EntryDetailsResolvedJob } from './use-entry-details-resolved-job';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

type EntryDetailsContentProps = {
  session: WorkSession;
  snapshot: EntryDetailsSnapshot;
  draft: EntryDetailsDraft;
  breaks: EntryDetailsDisplayedBreaks;
  resolvedJob: EntryDetailsResolvedJob | null;
  jobDetailUrl: string | null;
  canEdit: boolean;
  editsByCorrectionOnly: boolean;
  inClosedPeriod: boolean;
  /** A command waits for its answer: nothing starts another one or leaves the dialog. */
  isPending: boolean;
  employeeDetailUrl: string | null;
  /** A link opens its page: the dialog closes. */
  onNavigate: () => void;
};

/** The work start or work end of the block as a fact. */
function ClockEntryRow({ entry, at }: { entry: TimeEntry; at: Date | null }) {
  return (
    <EntryFact
      label={getEntryLabel(entry)}
      status={getEntryStatus(entry)}
      notes={[entry.isManual && MANUAL_ENTRY_NOTE]}
    >
      {at ? formatDateTime(at) : '-'}
    </EntryFact>
  );
}

/** The total of several breaks; one break already shows its own length. */
function TotalBreakRow({ breaks }: { breaks: EntryDetailsDisplayedBreaks }) {
  if (breaks.displayedBreaks.length < 2) return null;
  return (
    <EntryFact label="Pausenzeit gesamt" strong>
      {formatDuration(breaks.totalBreakMinutes)}
    </EntryFact>
  );
}

function AddBreakButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <Button
      id={ENTRY_DETAILS_FOCUS.addBreak}
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      className="justify-self-start"
    >
      <Plus aria-hidden />
      Pause hinzufügen
    </Button>
  );
}

function DetailsSummary({
  snapshot,
  breaks,
  resolvedJob,
  jobDetailUrl,
  employeeDetailUrl,
  isPending,
  onNavigate,
}: EntryDetailsContentProps) {
  return (
    <EntryDetailsSummary
      employeeName={snapshot.employeeName}
      employeeDetailUrl={employeeDetailUrl}
      resolvedJob={resolvedJob}
      jobDetailUrl={jobDetailUrl}
      isOrphan={snapshot.isOrphan}
      isActiveBlock={snapshot.isActiveBlock}
      totalWorkMinutes={breaks.totalWorkMinutes}
      isPending={isPending}
      onNavigate={onNavigate}
    />
  );
}

/** Why the block ends or cannot be changed as it stands, in the order a reader meets the questions. */
function EntryDetailsNotices({
  session,
  snapshot,
  canEdit,
  editsByCorrectionOnly,
  inClosedPeriod,
}: Pick<
  EntryDetailsContentProps,
  'session' | 'snapshot' | 'canEdit' | 'editsByCorrectionOnly' | 'inClosedPeriod'
>) {
  const { interactiveSession, actualClockOutEntry, hasCanonicalSegment, isOrphan } = snapshot;
  const endsBeforeTheDay =
    !isOrphan &&
    !actualClockOutEntry &&
    !interactiveSession.isOnBreakBlock &&
    (session.endEntryType === 'break_start' || !snapshot.isActiveBlock);
  const notices = [
    inClosedPeriod && SHARED_FAILURE_MESSAGES.period_closed,
    snapshot.isAutomaticBreakMode &&
      canEdit &&
      !isOrphan &&
      'Pausen werden in dieser Organisation automatisch abgezogen. Deshalb kann in diesem Dialog keine manuelle Pause hinzugefügt werden.',
    endsBeforeTheDay &&
      'Dieser Arbeitsblock endet hier, weil danach die Arbeit in einem neuen Arbeitsblock oder Auftrag weitergeführt wurde. Das ist kein Arbeitsende des gesamten Arbeitstages.',
    hasCanonicalSegment
      ? 'Aktivitätsabschnitte werden in der Zeiterfassung korrigiert und sind im Kalender schreibgeschützt.'
      : editsByCorrectionOnly && CHANGES_BY_CORRECTION_ONLY,
  ].filter((notice) => typeof notice === 'string');
  return notices.map((notice) => (
    <p key={notice} className="text-xs text-muted-foreground">
      {notice}
    </p>
  ));
}

/** What a break's rows and fields both show. */
function breakProps(
  { snapshot, breaks }: Pick<EntryDetailsContentProps, 'snapshot' | 'breaks'>,
  workBreak: EditableBreak,
  index: number,
) {
  return {
    workBreak,
    index,
    minutes: breaks.breakMinutes(workBreak),
    isClockedOut: snapshot.isClockedOut,
    isAutomaticBreakMode: snapshot.isAutomaticBreakMode,
    entryUserId: snapshot.entryUserId,
    entryOrganizationId: snapshot.entryOrganizationId,
  };
}

/** The block as it is recorded: facts under each other. */
export function EntryDetailsFacts(props: EntryDetailsContentProps) {
  const { snapshot, draft, breaks, canEdit } = props;
  const { startEntry, actualClockOutEntry, clockInDate, clockOutDate, isOrphan } = snapshot;
  const stillWorks =
    snapshot.isActiveBlock &&
    !snapshot.interactiveSession.isOnBreakBlock &&
    breaks.displayedBreaks.length === 0;
  const offersBreak =
    canEdit &&
    !snapshot.isAutomaticBreakMode &&
    snapshot.sessionBreaks.length === 0 &&
    !!clockInDate &&
    !!clockOutDate &&
    !isOrphan;
  return (
    <div className="grid gap-3">
      <EntryFacts>
        <DetailsSummary {...props} />
        {startEntry && <ClockEntryRow entry={startEntry} at={clockInDate} />}
        {breaks.displayedBreaks.map((workBreak, index) => (
          <EntryDetailsBreakRows key={workBreak.key} {...breakProps(props, workBreak, index)} />
        ))}
        <TotalBreakRow breaks={breaks} />
        {actualClockOutEntry && <ClockEntryRow entry={actualClockOutEntry} at={clockOutDate} />}
        {stillWorks && (
          <EntryFact label="Arbeitsende">
            <span className="text-muted-foreground">Noch aktiv</span>
          </EntryFact>
        )}
      </EntryFacts>
      {offersBreak && <AddBreakButton disabled={props.isPending} onClick={draft.handleStartEditWithBreak} />}
      <EntryDetailsNotices {...props} />
    </div>
  );
}

/** The breaks of the edited block. The automatic one follows from the times, so nobody edits it. */
function EditedBreaks(props: EntryDetailsContentProps) {
  const { snapshot, draft, breaks, canEdit } = props;
  const { displayedBreaks } = breaks;
  // Hidden while empty: „Pause hinzufügen“ below stands for a block without a break.
  if (displayedBreaks.length === 0) return null;
  const total = <TotalBreakRow breaks={breaks} />;
  if (snapshot.isAutomaticBreakMode)
    return (
      <EntryFacts>
        {displayedBreaks.map((workBreak, index) => (
          <EntryDetailsBreakRows key={workBreak.key} {...breakProps(props, workBreak, index)} />
        ))}
        {total}
      </EntryFacts>
    );
  return (
    <>
      <div className="divide-y border-y">
        {displayedBreaks.map((workBreak, index) => (
          <EntryDetailsBreakFields
            key={workBreak.key}
            {...breakProps(props, workBreak, index)}
            canRemove={
              canEdit &&
              (!workBreak.breakEndEntry ||
                workBreak.breakEndEntry.id !== snapshot.interactiveSession.sharedBreakEndId)
            }
            onRemoveBreak={draft.handleRemoveBreak}
            onBreakChange={draft.handleBreakChange}
          />
        ))}
      </div>
      {displayedBreaks.length > 1 && <EntryFacts>{total}</EntryFacts>}
    </>
  );
}

/** The same block while its times are edited. */
export function EntryDetailsFields(props: EntryDetailsContentProps) {
  const { snapshot, draft, canEdit } = props;
  const { startEntry, actualClockOutEntry, isAutomaticBreakMode, isOrphan } = snapshot;
  const { editedBlockDate, editedClockIn, editedClockOut } = draft;
  const offersBreak =
    canEdit &&
    !isAutomaticBreakMode &&
    draft.editedBreaks.length === 0 &&
    !!editedClockIn &&
    !!editedClockOut &&
    !isOrphan;
  return (
    <>
      <EntryFacts>
        <DetailsSummary {...props} />
      </EntryFacts>
      {editedBlockDate && (
        <Field
          density="form"
          label="Datum des Arbeitsblocks"
          required
          htmlFor={ENTRY_DETAILS_FOCUS.date}
          description="Dieses Datum gilt für alle Zeiten dieses Arbeitsblocks."
        >
          <DatePicker value={editedBlockDate} onChange={draft.handleBlockDateChange} />
        </Field>
      )}
      {startEntry && editedClockIn && (
        <EntryDetailsTimeField
          entryType={startEntry.entryType}
          value={editedClockIn}
          recordedAt={startEntry.timestamp}
          onChange={draft.setEditedClockIn}
          label={getEntryLabel(startEntry)}
          status={getEntryStatus(startEntry)}
        />
      )}
      <EditedBreaks {...props} />
      {offersBreak && <AddBreakButton disabled={props.isPending} onClick={draft.handleAddBreak} />}
      {actualClockOutEntry && editedClockOut && (
        <EntryDetailsTimeField
          entryType={actualClockOutEntry.entryType}
          value={editedClockOut}
          recordedAt={actualClockOutEntry.timestamp}
          onChange={draft.setEditedClockOut}
          label={getEntryLabel(actualClockOutEntry)}
          status={getEntryStatus(actualClockOutEntry)}
        />
      )}
      <EntryDetailsNotices {...props} />
    </>
  );
}
