import { FigureMarker } from '@/components/ui/figure-marker';
import { figureClass } from '@/components/ui/figure';
import { getInitials } from '@/lib/members/profile-name';
import Link from 'next/link';
import { TaskFacts, taskLine, taskFacts, taskHeading } from './aufgaben-facts';
import { ArrowUpRight, Wrench, KeyRound, FileCheck, Euro, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { KindIcon } from '@/components/ui/kind-icon';
import { ListPreview, ListPreviewRow } from '@/components/shared/list-rows';
import type { useListPreview } from '@/components/shared/list-preview';
import { StatusPill } from '@/components/ui/badge';
import { InitialsStack } from '@/components/ui/avatar';
import { formatGermanDateRange, formatDayRange } from '@/lib/utils';

import { formatOpenSince, type AttentionTaskSection } from '@/lib/attention/task-sections';
import type { AttentionTask } from '@/lib/attention/types';
import { TaskPresentation } from './task-link';
import { TaskRow } from './aufgaben-task-row';
import type { RefusedPhoneTask } from './use-refused-phone-settlement';
import { refusedPhoneOrigin } from './refused-phone-origin';

export const AREA = {
  time: 'Team',
  vacation: 'Team',
  joinRequest: 'Team',
  accountDeletion: 'Team',
  callback: 'Verkauf',
  request: 'Verkauf',
  followUp: 'Verkauf',
  extra: 'Verkauf',
  siteAccess: 'Betrieb',
  kiApproval: 'Betrieb',
  visitReplan: 'Ausführung',
  visitReview: 'Ausführung',
  refusedPhoneWork: 'Ausführung',
  overdueJob: 'Ausführung',
  dueMaintenance: 'Ausführung',
  dispatchAcknowledgement: 'Ausführung',
  dispatchChallenge: 'Ausführung',
  parkingReview: 'Ausführung',
  dueDefect: 'Ausführung',
  artifact: 'Ausführung',
  handover: 'Ausführung',
} satisfies Record<AttentionTaskSection['key'], string>;

type Row = {
  task: AttentionTask;
  section: { key: AttentionTaskSection['key']; title: string; icon: LucideIcon };
};
const LABELS: Partial<Record<AttentionTask['sourceType'], string>> = {
  vacation_request_approval: 'Urlaubsantrag',
  time_correction_approval: 'Zeitkorrektur',
  work_handover_review: 'Übergabe prüfen',
  client_request_open: 'Anfrage',
  organization_join_request: 'Beitrittsanfrage',
  dispatch_acknowledgement: 'Einsatz bestätigen',
  order_extra_open: 'Nachtrag',
  time_session_approval: 'Zeitfreigabe',
  time_change_request_approval: 'Änderungsantrag',
  planning_visit_replan: 'Einsatz umplanen',
  job_past_last_visit: 'Überfälliger Auftrag',
  maintenance_due: 'Fällige Wartung',
  account_deletion_request: 'Kontolöschung',
  dispatch_challenge_open: 'Offene Rückfrage',
  work_blocker_review: 'Wiedervorlage',
  client_follow_up: 'Nachfassaktion',
  work_defect_due: 'Fälliger Mangel',
  work_artifact_review: 'Arbeitsnachweis prüfen',
  work_artifact_correction: 'Arbeitsnachweis korrigieren',
};

const ICONS: Partial<Record<AttentionTaskSection['key'], LucideIcon>> = {
  visitReview: Wrench,
  siteAccess: KeyRound,
  handover: FileCheck,
  extra: Euro,
};

type Leave = Extract<AttentionTask, { sourceType: 'vacation_request_approval' }>;
function leaveTitle({ startDate: start, endDate: end }: Leave) {
  return (
    'Urlaub ' +
    (start === end || start.slice(0, 4) !== end.slice(0, 4)
      ? formatGermanDateRange(start, end)
      : formatDayRange(
          { day: start.slice(8), month: start.slice(5, 7) },
          { day: end.slice(8), month: end.slice(5, 7) },
          'numbers',
        ))
  );
}

export type PreviewEvents = ReturnType<ReturnType<typeof useListPreview<AttentionTask>>['rowProps']>;
export function TaskEntry(props: Row & { events: PreviewEvents; desktop: boolean; wrapDetails: boolean }) {
  const { task, section, events, desktop } = props;
  const kind = LABELS[task.sourceType] ?? section.title;
  const icon =
    section.key === 'vacation' ? (
      <KindIcon kind="vacation" selected={events.selected} />
    ) : (
      <KindIcon action={ICONS[section.key] ?? section.icon} selected={events.selected} />
    );
  const age = 'openSinceDays' in task ? formatOpenSince(task.openSinceDays) : '';
  return (
    <TaskPresentation
      value={({ href, ariaLabel, sourceId, title: original }) => {
        const { title, number } = taskHeading(task, original);
        const link = { href, 'aria-label': ariaLabel, 'data-task-source': sourceId };
        const leave = task.sourceType === 'vacation_request_approval' ? task : null;
        const description = leave
          ? `${leave.personName} · ${leave.totalDays.toLocaleString('de-DE')} ${leave.totalDays === 1 ? 'Arbeitstag' : 'Arbeitstage'}${leave.dayPortion === 'half_day' ? ' (halbtags)' : ''}`
          : taskLine(task, number);
        const date = leave ? formatGermanDateRange(leave.startDate, leave.endDate) : null;
        return (
          <ListPreviewRow
            {...events}
            link={{ ...link, 'aria-description': [date, description, age].filter(Boolean).join(' · ') }}
            kind={kind}
            icon={icon}
            age={age}
            title={
              <span className={desktop ? 'truncate' : 'whitespace-normal wrap-anywhere'}>
                {leave ? leaveTitle(leave) : title}
              </span>
            }
            description={
              props.wrapDetails ? (
                <span className="whitespace-normal wrap-anywhere">{description}</span>
              ) : (
                description
              )
            }
          />
        );
      }}
    >
      <TaskRow task={task} />
    </TaskPresentation>
  );
}
export function TaskPreview({ task, section, businessDate }: Row & { businessDate: string | undefined }) {
  const heading = (
    <>
      <KindIcon action={ICONS[section.key] ?? section.icon} />
      {LABELS[task.sourceType] ?? section.title} · {AREA[section.key]}
    </>
  );
  if (task.sourceType === 'field_sync_refusal') return <Refusal task={task} heading={heading} />;
  const vacation = task.sourceType === 'vacation_request_approval' ? task : null;
  return (
    <TaskPresentation
      value={({ href, title: original }) => {
        const { title, number } = taskHeading(task, original);
        return (
          <ListPreview
            heading={heading}
            title={vacation ? leaveTitle(vacation) : title}
            meta={
              vacation ? (
                <>
                  <Applicant name={vacation.personName} /> · {formatOpenSince(vacation.openSinceDays)}
                  <StatusPill domain="vacation" state="pending">
                    Zur Prüfung
                  </StatusPill>
                </>
              ) : (
                'openSinceDays' in task && formatOpenSince(task.openSinceDays)
              )
            }
            facts={
              <>
                {vacation && (
                  <p className="mb-4 text-muted-foreground">
                    <span className={figureClass('key', 'text-foreground')}>
                      {vacation.totalDays.toLocaleString('de-DE')}
                    </span>{' '}
                    {vacation.totalDays === 1 ? 'Arbeitstag' : 'Arbeitstage'}
                  </p>
                )}
                <TaskFacts facts={taskFacts(task, number, businessDate)} />
              </>
            }
          >
            <Button asChild>
              <Link href={href}>
                {href === '/zeiterfassung?tab=approvals' ? 'Zur Zeiterfassung' : 'Öffnen'}
              </Link>
            </Button>
            {vacation && (
              <Button variant="link" className="ml-auto" asChild>
                <Link href={'/kalender?date=' + vacation.startDate}>
                  Im Kalender ansehen
                  <ArrowUpRight />
                </Link>
              </Button>
            )}
          </ListPreview>
        );
      }}
    >
      <TaskRow task={task} />
    </TaskPresentation>
  );
}
export function PhoneSummary({ count }: { count: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <FigureMarker family="waiting" />
      <span className={figureClass('key', 'text-foreground')}>{count}</span> zur Prüfung
    </span>
  );
}

function Applicant({ name }: { name: string }) {
  const parts = name.split(' ');
  const initials = getInitials(parts[0] ?? null, parts.length > 1 ? (parts.at(-1) ?? null) : null);
  return (
    <>
      <InitialsStack people={[{ name, initials }]} />
      {name}
    </>
  );
}
function Refusal({ task, heading }: { task: RefusedPhoneTask; heading: React.ReactNode }) {
  return (
    <ListPreview
      heading={heading}
      title={task.personName + ' · ' + task.workName}
      meta={refusedPhoneOrigin(task)}
      facts={<TaskFacts facts={taskFacts(task, null)} />}
    >
      {task.links.map((link, index) => (
        <Button variant={index === 0 ? 'default' : 'outline'} asChild key={link.href}>
          <Link href={link.href}>{link.label}</Link>
        </Button>
      ))}
    </ListPreview>
  );
}
