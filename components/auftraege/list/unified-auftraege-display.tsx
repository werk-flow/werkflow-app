import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { LiveDot } from '@/components/ui/live-dot';
import { InitialsStack } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { PlainButton } from '@/components/ui/plain-button';
import { ListProgress } from '@/components/ui/progress';
import { getInitials } from '@/lib/members/profile-name';
import { JOB_PRIORITY_LABELS, progressJobCount, type Job, type ProjectWithDetails } from '@/lib/jobs/types';
import { cn, formatGermanDate } from '@/lib/utils';
import { TrafficLight } from '../project-detail/project-detail-status';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { jobPriorityMark } from '../job-priority';
import { jobStatusPill, projectStatusPill } from '../job-status';

export function buildMemberLookup(members: OrgMemberOption[]): Map<string, OrgMemberOption> {
  const map = new Map<string, OrgMemberOption>();
  for (const m of members) map.set(m.userId, m);
  return map;
}

export const missing = <span className="text-muted-foreground">—</span>;

export function team(userIds: string[], lookup: Map<string, OrgMemberOption>, limit = 3) {
  if (!userIds.length) return missing;
  const people = userIds.map((id) => {
    const member = lookup.get(id);
    if (!member) return { name: 'Unbekannt', firstName: 'Unbekannt', initials: '?' };
    const { firstName, lastName } = member;
    return { name: `${firstName} ${lastName}`, firstName, initials: getInitials(firstName, lastName) };
  });
  return (
    <span className="flex items-center gap-2">
      <InitialsStack people={people} limit={limit} />
      {people.length <= 2 && (
        <span className="hidden w-px flex-1 truncate text-sm font-normal 2xl:block">
          {people.map((person) => person.firstName).join(', ')}
        </span>
      )}
    </span>
  );
}

export function customerPlace(clientName: string, location: string | null, separator: ', ' | ' · ') {
  return location ? `${clientName}${separator}${location}` : clientName;
}

export function projectDates({ plannedStartDate, plannedEndDate }: ProjectWithDetails) {
  if (!plannedStartDate && !plannedEndDate) return null;
  return `${formatGermanDate(plannedStartDate, { empty: '—' })} – ${formatGermanDate(plannedEndDate, { empty: '—' })}`;
}

export function workState(record: Job | ProjectWithDetails, prioritySize?: 'xs') {
  const state = 'jobNumber' in record ? jobStatusPill(record) : projectStatusPill(record);
  const parked = 'jobNumber' in record ? record.status === 'geparkt' : record.statusOverride === 'geparkt';
  const [label, source] = state.children.split(' · ');
  const pill = (
    <>
      {parked && state.state !== 'cancelled' && state.state !== 'geparkt' && (
        <StatusPill domain="job" state="geparkt">
          Geparkt
        </StatusPill>
      )}
      <StatusPill {...state}>{label}</StatusPill>
    </>
  );
  const priority =
    'jobNumber' in record &&
    (record.priority === 'hoch' ? (
      <span className="flex text-foreground">
        {jobPriorityMark(record.priority, prioritySize && { size: prioritySize })}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">{JOB_PRIORITY_LABELS[record.priority]}</span>
    ));
  return { pill, source, priority };
}

export function phoneStatus(pill: ReactNode, active?: boolean) {
  return (
    <div className="flex max-w-40 shrink-0 items-center gap-2">
      {active && <LiveDot />}
      <div className="flex flex-col items-end gap-1">{pill}</div>
    </div>
  );
}

export function phoneSummary(
  record: Job | ProjectWithDetails,
  date: ReactNode,
  active?: boolean,
  progress?: ReactNode,
  compactRow = false,
) {
  const { pill, source, priority } = workState(record, 'xs');
  const parts = Object.entries({
    number: 'jobNumber' in record ? record.jobNumber : record.projectNumber,
    reason: record.parkingReason,
    ...(compactRow ? { source, date } : { date, source }),
    priority,
  }).filter(([, value]) => value);
  // Each separator hangs left of its item, so the edge hides it where a line starts.
  const meta = (
    <div className="overflow-hidden">
      <div className="-ml-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        {parts.map(([key, value], index) => (
          <span key={key} className="-ml-1 flex items-center tabular-nums wrap-anywhere">
            <span className="w-2 shrink-0">{index > 0 && '·'}</span>
            <span>{value}</span>
          </span>
        ))}
        {progress && (
          <div
            className={cn('ml-1 flex items-center gap-1.5', compactRow && 'w-full min-h-9 flex-wrap pr-12')}
          >
            {progress}
          </div>
        )}
      </div>
    </div>
  );
  return { status: phoneStatus(pill, active), meta };
}

export function projectProgress(project: ProjectWithDetails, trafficLight: 'green' | 'yellow' | 'red') {
  const total = progressJobCount(project);
  return (
    <div className="flex items-center gap-2">
      {!total && missing}
      {total > 0 && (
        <ListProgress
          done={project.completedJobCount}
          total={total}
          label={`Erledigte Aufträge des Projekts: ${project.completedJobCount} von ${total}`}
        />
      )}
      <TrafficLight status={trafficLight} />
    </div>
  );
}

export function ProjectToggle({
  expanded,
  onToggle,
  card = false,
}: {
  expanded: boolean;
  onToggle: () => void;
  card?: boolean;
}) {
  return (
    <PlainButton
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-sm hover:bg-hover',
        !card && 'md:size-9',
      )}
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
