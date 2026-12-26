import { useState } from 'react';
import { CalendarEntryDialog } from '@/components/kalender/calendar-entry-dialog';
import {
  DispatchPanelRowDialogs,
  useDispatchPanelRowDialogs,
} from '@/components/kalender/dispatch-panel-row-dialogs';
import { PlanningOccurrenceEditDialog } from '@/components/kalender/planning-occurrence-edit-dialog';
import { PlanningWarningDialog } from '@/components/kalender/planning-warning-dialog';
import { BannerProvider } from '@/components/ui/banner';
import type { DispatchOverviewOccurrence } from '@/lib/dispatch/types';
import { contractJob } from './calendar-service-boundaries';

const visit = {
  ...contractJob('Heizungswartung'),
  occurrenceId: 'visit',
  seriesId: 'series',
  plannedTime: '09:00',
};
const commitment: DispatchOverviewOccurrence = {
  occurrenceId: visit.occurrenceId,
  occurrenceVersion: 1,
  seriesId: visit.seriesId,
  jobId: 'job',
  jobNumber: null,
  title: visit.title,
  clientName: null,
  timeKind: 'timed',
  startAt: '2026-09-08T07:00:00Z',
  endAt: '2026-09-08T08:00:00Z',
  startDate: null,
  endDateExclusive: null,
  locationText: null,
  siteName: null,
  siteAccessNotes: null,
  assignedEmployeeRecordIds: [],
  dispatch: null,
  commitment: null,
  commitmentMismatch: false,
};

export function CalendarDialogButtons() {
  const [dialog, setDialog] = useState('');
  const rows = useDispatchPanelRowDialogs();
  const close = () => setDialog('');
  return (
    <BannerProvider>
      <h1>Komponentenverträge</h1>
      <button onClick={() => setDialog('create')}>Eintrag</button>
      <button onClick={() => setDialog('series')}>Serie</button>
      <button onClick={() => setDialog('visit')}>Einzeltermin</button>
      <button onClick={() => setDialog('warning')}>Hinweise</button>
      <button onClick={() => rows.setCommitmentEntry(commitment)}>Zusage</button>
      <button onClick={() => rows.setWithdrawCommitment({ commitmentId: 'commitment', rowKey: 'visit' })}>
        Zusage zurücknehmen
      </button>
      <button onClick={() => rows.setCancelDispatch({ dispatchId: 'dispatch', rowKey: 'visit' })}>
        Einsatz zurücknehmen
      </button>
      <button onClick={() => rows.setResolveChallengeId('challenge')}>Rückfrage</button>
      {dialog === 'create' && (
        <CalendarEntryDialog
          open
          onOpenChange={close}
          preselectedDate={new Date('2026-09-08T12:00:00Z')}
          preselectedClockInTime="09:30"
          preselectedClockOutTime="10:30"
        />
      )}
      {(dialog === 'series' || dialog === 'visit') && (
        <PlanningOccurrenceEditDialog
          open
          onOpenChange={close}
          job={dialog === 'series' ? visit : { ...visit, seriesId: null, timeKind: 'all_day' }}
        />
      )}
      {dialog === 'warning' && (
        <PlanningWarningDialog
          open
          onOpenChange={close}
          onConfirm={close}
          conflicts={[
            {
              kind: 'overlap',
              severity: 'warning',
              employeeRecordId: null,
              employeeName: 'Alex Test',
              localDate: '2026-09-08',
              message: 'Der Termin überschneidet sich mit einem anderen Termin.',
              details: {},
            },
          ]}
        />
      )}
      <DispatchPanelRowDialogs dialogs={rows} settleRow={close} />
    </BannerProvider>
  );
}
