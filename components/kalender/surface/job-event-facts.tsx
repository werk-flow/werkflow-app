import { Briefcase, Building2, Clock, CalendarDays, MapPin, UserX, Users } from 'lucide-react';
import type { CalendarJob } from '@/lib/jobs/types';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { formatBerlinDateTime } from '@/lib/utils';
import { cardAssigneeMarks } from '@/lib/calendar/absence-marks';
import { formatRefusalDate } from '@/lib/calendar/messages';
import { useBoardAbsences } from '../board-absences-context';
import { cardTime } from './calendar-card';

/** When, for whom, where and with whom the occurrence is planned, and which assignee is away then. */
export function JobEventFacts({
  job,
  memberNames,
}: {
  job: CalendarJob;
  memberNames: Record<string, string>;
}) {
  const absences = useBoardAbsences();
  const absent = cardAssigneeMarks(job, absences);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-2 text-muted-foreground">
        {job.entryKind === 'internal' ? (
          <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {job.entryKind === 'internal' ? 'Interner Termin' : 'Geplanter Auftragsbesuch'}
          {job.plannedDate ? ` · ${formatRefusalDate(job.plannedDate)}` : ''}
          {job.plannedTime &&
            (job.endAt && formatBerlinLocalDate(job.endAt) !== job.plannedDate
              ? ` ${job.plannedTime} – ${formatBerlinDateTime(job.endAt)}`
              : ` ${cardTime(job)}`)}
          {job.isException ? ' · angepasster Einzeltermin' : ''}
        </span>
      </div>
      {job.clientName && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">{job.clientName}</span>
        </div>
      )}
      {job.projectName && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Briefcase className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">
            Projekt: {job.projectName}
            {job.projectNumber && ` (${job.projectNumber})`}
          </span>
        </div>
      )}
      {(job.location ?? job.clientAddress) && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">{job.location ?? job.clientAddress}</span>
        </div>
      )}
      {job.assignedUserIds.length > 0 && (
        <div className="flex items-start gap-2 text-muted-foreground">
          <Users className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">
            {job.assignedUserIds.map((userId) => memberNames[userId] ?? 'Mitarbeiter').join(', ')}
          </span>
        </div>
      )}
      {absent.length > 0 && (
        <div className="flex items-start gap-2 font-medium text-warning-text" data-card-absence="">
          <UserX className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{absent.map(({ name, mark }) => `${name}: ${mark}`).join(', ')}</span>
        </div>
      )}
    </div>
  );
}
