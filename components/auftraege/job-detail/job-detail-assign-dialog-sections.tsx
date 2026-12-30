'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useOrganization } from '@/components/organization/organization-context';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import type { ReadFailure } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { EmployeeMultiSelect, type OrgMemberOption } from '../shared/employee-multi-select';
import type { JobDetailAssignments } from './use-job-detail-assignments';

type AvailabilityRead =
  | { state: 'loading' }
  | { state: 'loaded'; notes: ReadonlyMap<string, string> }
  | { state: 'failed' };

/**
 * Who cannot be planned on the visit date (left, not yet started, app access
 * ended), read while the dialog is open. For a job with a planned visit the
 * save checks the same facts on the server; without one, only these marks
 * show them. The read names the organization, so a switch refuses it.
 */
function useAssignmentAvailability(open: boolean, localDate: string | null) {
  const { activeOrgId } = useOrganization();
  const organizationId = activeOrgId ?? '';
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${organizationId}:${localDate ?? 'heute'}:${attempt}`;
  const [settled, setSettled] = useState<{ key: string; read: AvailabilityRead } | null>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void readInBackground('assignment-availability', { organizationId, localDate }, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setSettled({
          key: requestKey,
          read: result.success
            ? { state: 'loaded', notes: new Map(result.notes.map((entry) => [entry.userId, entry.note])) }
            : { state: 'failed' },
        });
      },
    );
    return () => controller.abort();
  }, [open, organizationId, localDate, requestKey]);
  const read: AvailabilityRead = settled?.key === requestKey ? settled.read : { state: 'loading' };
  return { read, retry: () => setAttempt((count) => count + 1) };
}

type JobDetailAssignDialogBodyProps = {
  assignment: JobDetailAssignments;
  members: OrgMemberOption[];
  membersFailure: ReadFailure | null;
  assessedForDate: string | null;
};

function JobDetailAssignDialogBody({
  assignment,
  members,
  membersFailure,
  assessedForDate,
  open,
}: JobDetailAssignDialogBodyProps & { open: boolean }) {
  const availability = useAssignmentAvailability(open, assessedForDate);
  const {
    assignSelectedIds,
    setAssignSelectedIds,
    setAssignmentTeamSourceId,
    setIsExpandingAssignmentTeam,
    assignError,
  } = assignment;

  return (
    <div className="py-4">
      <Field label="Mitarbeiter">
        <EmployeeMultiSelect
          members={members}
          loadFailure={membersFailure}
          selectedIds={assignSelectedIds}
          onSelectionChange={setAssignSelectedIds}
          assessedForDate={assessedForDate}
          onTeamApplied={setAssignmentTeamSourceId}
          onTeamExpansionPendingChange={setIsExpandingAssignmentTeam}
          memberNotes={availability.read.state === 'loaded' ? availability.read.notes : undefined}
        />
      </Field>
      {availability.read.state === 'failed' && (
        <SectionError
          title="Austritte und beendete App-Zugänge konnten nicht geladen werden"
          onRetry={availability.retry}
        >
          Für einen geplanten Termin prüft WerkFlow sie beim Speichern trotzdem.
        </SectionError>
      )}
      <ErrorText className="mt-3">{assignError}</ErrorText>
    </div>
  );
}

type JobDetailAssignDialogFooterProps = {
  assignment: JobDetailAssignments;
  onOpenChange: (open: boolean) => void;
};

function JobDetailAssignDialogFooter({ assignment, onOpenChange }: JobDetailAssignDialogFooterProps) {
  const { isAssigning, isExpandingAssignmentTeam, handleAssignEmployees } = assignment;

  return (
    <DialogFooter>
      <Button
        variant="outline"
        onClick={() => onOpenChange(false)}
        disabled={isAssigning || isExpandingAssignmentTeam}
      >
        Abbrechen
      </Button>
      <Button
        pending={isAssigning}
        onClick={handleAssignEmployees}
        disabled={isAssigning || isExpandingAssignmentTeam}
      >
        Speichern
      </Button>
    </DialogFooter>
  );
}

/** The „Mitarbeiter zuweisen“ dialog; it stays open while the assignment saves. */
export function JobDetailAssignDialog({
  open,
  onOpenChange,
  ...bodyProps
}: JobDetailAssignDialogBodyProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { assignment } = bodyProps;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      pending={assignment.isAssigning || assignment.isExpandingAssignmentTeam}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Mitarbeiter zuweisen</DialogTitle>
        </DialogHeader>
        <JobDetailAssignDialogBody {...bodyProps} open={open} />
        <JobDetailAssignDialogFooter assignment={assignment} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  );
}
