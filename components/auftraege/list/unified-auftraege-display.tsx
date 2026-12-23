import { ChevronRight } from 'lucide-react';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { PlainButton } from '@/components/ui/plain-button';
import { ListProgress } from '@/components/ui/progress';
import { getInitials } from '@/lib/members/profile-name';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { cn, formatGermanDate } from '@/lib/utils';
import { TrafficLight } from '../project-detail/project-detail-status';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { jobStatusPill, projectStatusPill } from '../job-status';

export function buildMemberLookup(members: OrgMemberOption[]): Map<string, OrgMemberOption> {
  const map = new Map<string, OrgMemberOption>();
  for (const m of members) map.set(m.userId, m);
  return map;
}

export function team(userIds: string[], lookup: Map<string, OrgMemberOption>, limit = 3) {
  const people = userIds.map((id) => {
    const member = lookup.get(id);
    return member
      ? {
          name: `${member.firstName} ${member.lastName}`,
          firstName: member.firstName,
          initials: getInitials(member.firstName, member.lastName),
        }
      : { name: 'Unbekannt', firstName: 'Unbekannt', initials: '?' };
  });
  return (
    <span className="inline-flex max-w-40 items-center gap-2">
      <InitialsStack people={people} limit={limit} />
      {!!people.length && (
        <span className="hidden min-w-0 truncate 2xl:block">
          {people.map((person) => person.firstName).join(', ')}
        </span>
      )}
    </span>
  );
}

export function customerPlace(clientName: string, location?: string | null) {
  return location ? `${clientName} · ${location}` : clientName;
}

export function planned(record: Job | ProjectWithDetails) {
  const date = plannedDate(record);
  return record.parkingReason ? (
    <span className="text-muted-foreground">{[record.parkingReason, date].filter(Boolean).join(' · ')}</span>
  ) : (
    date || '—'
  );
}

function plannedDate(record: Job | ProjectWithDetails) {
  if ('plannedDate' in record) {
    if (!record.plannedDate) return null;
    return [formatGermanDate(record.plannedDate), record.plannedTime].filter(Boolean).join(', ');
  }
  if (!record.plannedStartDate && !record.plannedEndDate) return null;
  return `${formatGermanDate(record.plannedStartDate, { empty: '—' })} – ${formatGermanDate(record.plannedEndDate, { empty: '—' })}`;
}

export function workState(record: Job | ProjectWithDetails) {
  const state = 'jobNumber' in record ? jobStatusPill(record) : projectStatusPill(record);
  const parked = 'jobNumber' in record ? record.status === 'geparkt' : record.statusOverride === 'geparkt';
  return (
    <>
      {parked && state.state !== 'geparkt' && (
        <StatusPill domain="job" state="geparkt">
          Geparkt
        </StatusPill>
      )}
      <StatusPill {...state} wrap />
    </>
  );
}

export function projectProgress(project: ProjectWithDetails, trafficLight: 'green' | 'yellow' | 'red') {
  return (
    <div className="flex items-center gap-2">
      <ListProgress
        done={project.completedJobCount}
        total={project.jobCount}
        label={`Erledigte Aufträge des Projekts: ${project.completedJobCount} von ${project.jobCount}`}
      />
      <TrafficLight status={trafficLight} />
    </div>
  );
}

export function ProjectToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <PlainButton
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className="flex size-11 shrink-0 items-center justify-center rounded-sm hover:bg-hover md:size-9"
      aria-label={expanded ? 'Projekt zuklappen' : 'Projekt aufklappen'}
      aria-expanded={expanded}
    >
      <ChevronRight
        className={cn(
          'size-4 text-muted-foreground transition-transform duration-200',
          expanded && 'rotate-90',
        )}
      />
    </PlainButton>
  );
}
