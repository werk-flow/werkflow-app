'use client';

import { Coffee, Info, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { WorkSession } from '@/lib/time-tracking/types';
import { EntryDetailsBreakCard } from './entry-details-break-card';
import { EntryDetailsClockEntryCard } from './entry-details-clock-entry-card';
import { EntryDetailsSummary } from './entry-details-summary';
import type { EntryDetailsDisplayedBreaks } from './use-entry-details-displayed-breaks';
import type { EntryDetailsDraft } from './use-entry-details-draft';
import type { EntryDetailsResolvedJob } from './use-entry-details-resolved-job';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

type EntryDetailsBreakControlsProps = {
  snapshot: EntryDetailsSnapshot;
  draft: EntryDetailsDraft;
  breaks: EntryDetailsDisplayedBreaks;
  canEdit: boolean;
};

/** The break total and the ways to add a break, below the break cards. */
function EntryDetailsBreakControls({ snapshot, draft, breaks, canEdit }: EntryDetailsBreakControlsProps) {
  const { isAutomaticBreakMode, sessionBreaks, clockInDate, clockOutDate, isOrphan } = snapshot;
  const { isEditing, editedBreaks, editedClockIn, editedClockOut, handleAddBreak, handleStartEditWithBreak } =
    draft;
  const { displayedBreaks, totalBreakMinutes } = breaks;
  const canAddBreak =
    canEdit &&
    !isAutomaticBreakMode &&
    isEditing &&
    editedBreaks.length === 0 &&
    !!editedClockIn &&
    !!editedClockOut &&
    !isOrphan;
  const canOfferAddBreak =
    canEdit &&
    !isAutomaticBreakMode &&
    !isEditing &&
    sessionBreaks.length === 0 &&
    !!clockInDate &&
    !!clockOutDate &&
    !isOrphan;

  return (
    <>
      {displayedBreaks.length > 1 && (
        <div className="rounded-md border border-warning-line bg-warning-soft px-3 py-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Coffee className="h-4 w-4 text-warning-soft-foreground" />
              <span className="text-sm font-medium">Pausenzeit gesamt</span>
            </div>
            <span className="text-base font-semibold text-warning-soft-foreground">
              {formatDuration(totalBreakMinutes)}
            </span>
          </div>
        </div>
      )}

      {isAutomaticBreakMode && canEdit && !isOrphan && (
        <div className="space-y-2 rounded-md border border-warning-line bg-warning-soft px-3 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled
            className="w-full gap-2 text-muted-foreground opacity-70"
          >
            <Plus className="h-4 w-4" />
            Pause hinzufügen
          </Button>
          <p className="text-xs text-muted-foreground">
            Pausen werden in dieser Organisation automatisch abgezogen. Deshalb kann in diesem Dialog keine
            manuelle Pause hinzugefügt werden.
          </p>
        </div>
      )}

      {canAddBreak && (
        <Button type="button" variant="outline" size="sm" onClick={handleAddBreak} className="w-full gap-2">
          <Plus className="h-4 w-4" />
          Pause hinzufügen
        </Button>
      )}

      {canOfferAddBreak && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleStartEditWithBreak}
          className="w-full gap-2"
        >
          <Plus className="h-4 w-4" />
          Pause hinzufügen
        </Button>
      )}
    </>
  );
}

type EntryDetailsNoticesProps = {
  session: WorkSession;
  snapshot: EntryDetailsSnapshot;
  isEditing: boolean;
  hasActualBreaks: boolean;
  editsByCorrectionOnly: boolean;
};

function EntryDetailsNotices({
  session,
  snapshot,
  isEditing,
  hasActualBreaks,
  editsByCorrectionOnly,
}: EntryDetailsNoticesProps) {
  const { interactiveSession, actualClockOutEntry, hasCanonicalSegment, isOrphan } = snapshot;
  const showBoundaryExplanation =
    !isOrphan &&
    !actualClockOutEntry &&
    !interactiveSession.isOnBreakBlock &&
    (session.endEntryType === 'break_start' || session.clockOut !== null);

  return (
    <>
      {!actualClockOutEntry &&
        !interactiveSession.isOnBreakBlock &&
        !isOrphan &&
        !hasActualBreaks &&
        !isEditing && (
          <div className="space-y-2 rounded-md border px-3 py-3">
            <div className="flex items-center justify-between">
              <Label>Arbeitsende</Label>
            </div>
            <p className="text-sm text-muted-foreground">Noch aktiv</p>
          </div>
        )}

      {showBoundaryExplanation && (
        <div className="rounded-md border border-info-line bg-info-soft px-3 py-3">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-soft-foreground" />
            <p className="text-xs text-muted-foreground">
              Dieser Arbeitsblock endet hier, weil danach die Arbeit in einem neuen Arbeitsblock oder Auftrag
              weitergeführt wurde. Das ist kein Arbeitsende des gesamten Arbeitstages.
            </p>
          </div>
        </div>
      )}

      {(hasCanonicalSegment || editsByCorrectionOnly) && (
        <div className="rounded-md border bg-panel px-3 py-3">
          <p className="text-xs text-muted-foreground">
            {hasCanonicalSegment
              ? 'Aktivitätsabschnitte werden in der Zeiterfassung korrigiert und sind im Kalender schreibgeschützt.'
              : 'Diese Zeit wurde schon korrigiert. Ändern kannst du sie nur mit einer neuen Zeitkorrektur in der Zeiterfassung.'}
          </p>
        </div>
      )}
    </>
  );
}

type EntryDetailsBreakCardsProps = {
  snapshot: EntryDetailsSnapshot;
  draft: EntryDetailsDraft;
  displayedBreaks: EntryDetailsDisplayedBreaks['displayedBreaks'];
  canEdit: boolean;
};

/** One card per shown break, editable while the dialog edits. */
function EntryDetailsBreakCards({ snapshot, draft, displayedBreaks, canEdit }: EntryDetailsBreakCardsProps) {
  return displayedBreaks.map((workBreak, index) => (
    <EntryDetailsBreakCard
      key={workBreak.key}
      workBreak={workBreak}
      index={index}
      isEditing={draft.isEditing}
      canEdit={canEdit}
      isAutomaticBreakMode={snapshot.isAutomaticBreakMode}
      editedBlockDate={draft.editedBlockDate}
      entryUserId={snapshot.entryUserId}
      entryOrganizationId={snapshot.entryOrganizationId}
      onRemoveBreak={draft.handleRemoveBreak}
      onBreakChange={draft.handleBreakChange}
    />
  ));
}

type EntryDetailsContentProps = {
  session: WorkSession;
  snapshot: EntryDetailsSnapshot;
  draft: EntryDetailsDraft;
  breaks: EntryDetailsDisplayedBreaks;
  resolvedJob: EntryDetailsResolvedJob | null;
  jobDetailUrl: string | null;
  canEdit: boolean;
  editsByCorrectionOnly: boolean;
  /** Closes the dialog and opens the linked detail page. */
  onNavigate: (url: string) => void;
};

/**
 * The body of the entry details dialog. The same content renders read-only
 * and, while editing, inside the dialog's form.
 */
export function EntryDetailsContent({
  session,
  snapshot,
  draft,
  breaks,
  resolvedJob,
  jobDetailUrl,
  canEdit,
  editsByCorrectionOnly,
  onNavigate,
}: EntryDetailsContentProps) {
  const { actualClockOutEntry, startEntry, entryUserId } = snapshot;
  const { isEditing, editedBlockDate, error } = draft;
  const { displayedBreaks, totalWorkMinutes } = breaks;
  const employeeDetailUrl = entryUserId ? `/mitarbeiter/${entryUserId}` : null;
  const hasActualBreaks = displayedBreaks.length > 0;

  return (
    <>
      <EntryDetailsSummary
        employeeName={snapshot.employeeName}
        employeeDetailUrl={employeeDetailUrl}
        resolvedJob={resolvedJob}
        jobDetailUrl={jobDetailUrl}
        isOrphan={snapshot.isOrphan}
        isActiveBlock={snapshot.isActiveBlock}
        totalWorkMinutes={totalWorkMinutes}
        onNavigate={onNavigate}
      />

      {isEditing && editedBlockDate && (
        <Field
          label="Datum des Arbeitsblocks"
          description="Dieses Datum gilt für alle Zeiten dieses Arbeitsblocks."
          className="rounded-md border px-3 py-3"
        >
          <DatePicker value={editedBlockDate} onChange={draft.handleBlockDateChange} />
        </Field>
      )}

      {startEntry && (
        <EntryDetailsClockEntryCard
          entry={startEntry}
          originalDate={snapshot.clockInDate}
          editedValue={draft.editedClockIn}
          onEditedValueChange={draft.setEditedClockIn}
          isEditing={isEditing}
          editedBlockDate={editedBlockDate}
        />
      )}

      <EntryDetailsBreakCards
        snapshot={snapshot}
        draft={draft}
        displayedBreaks={displayedBreaks}
        canEdit={canEdit}
      />

      <EntryDetailsBreakControls snapshot={snapshot} draft={draft} breaks={breaks} canEdit={canEdit} />

      {actualClockOutEntry && (
        <EntryDetailsClockEntryCard
          entry={actualClockOutEntry}
          originalDate={snapshot.clockOutDate}
          editedValue={draft.editedClockOut}
          onEditedValueChange={draft.setEditedClockOut}
          isEditing={isEditing}
          editedBlockDate={editedBlockDate}
        />
      )}

      <EntryDetailsNotices
        session={session}
        snapshot={snapshot}
        isEditing={isEditing}
        hasActualBreaks={hasActualBreaks}
        editsByCorrectionOnly={editsByCorrectionOnly}
      />

      <ErrorText>{error}</ErrorText>
    </>
  );
}
