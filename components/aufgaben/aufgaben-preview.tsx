import { FigureMarker } from '@/components/ui/figure-marker';
import { figureClass } from '@/components/ui/figure';
import { getInitials } from '@/lib/members/profile-name';
import Link from 'next/link';
import { ArrowUpRight, type LucideIcon } from 'lucide-react';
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
export function TaskEntry(props: Row & { events: PreviewEvents; desktop: boolean }) {
  const { task, section, events, desktop } = props;
  const kind = LABELS[task.sourceType] ?? section.title;
  const icon =
    section.key === 'vacation' ? (
      <KindIcon kind="vacation" selected={events.selected} />
    ) : (
      <KindIcon action={section.icon} />
    );
  const age = 'openSinceDays' in task ? formatOpenSince(task.openSinceDays) : '';
  return (
    <TaskPresentation
      value={({ href, ariaLabel, sourceId, title, children }) => {
        const link = { href, 'aria-label': ariaLabel, 'data-task-source': sourceId };
        const leave = task.sourceType === 'vacation_request_approval' ? task : null;
        const wrap = desktop ? 'truncate' : 'whitespace-normal wrap-anywhere';
        const date = leave && formatGermanDateRange(leave.startDate, leave.endDate);
        return (
          <ListPreviewRow
            {...events}
            link={{ ...link, 'aria-description': date ?? undefined }}
            kind={kind}
            icon={icon}
            age={age}
            title={<span className={wrap}>{leave ? leaveTitle(leave) : title}</span>}
            description={
              leave ? (
                <span className={wrap}>
                  {title} · {leave.totalDays.toLocaleString('de-DE')}{' '}
                  {leave.totalDays === 1 ? 'Arbeitstag' : 'Arbeitstage'}
                  {leave.dayPortion === 'half_day' ? ' (halbtags)' : ''}
                </span>
              ) : (
                <div className={desktop ? 'line-clamp-1' : wrap}>{children}</div>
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
export function TaskPreview({ task, section }: Row) {
  const heading = (
    <>
      <KindIcon action={section.icon} />
      {LABELS[task.sourceType] ?? section.title} · {AREA[section.key]}
    </>
  );
  if (task.sourceType === 'field_sync_refusal') return <Refusal task={task} heading={heading} />;
  const vacation = task.sourceType === 'vacation_request_approval' ? task : null;
  return (
    <TaskPresentation
      value={({ href, title, children }) => (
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
              <>
                {children}
                {'openSinceDays' in task && formatOpenSince(task.openSinceDays)}
              </>
            )
          }
          facts={
            vacation && (
              <>
                <p className="mb-4 text-muted-foreground">
                  <span className={figureClass('key', 'text-foreground')}>
                    {vacation.totalDays.toLocaleString('de-DE')}
                  </span>{' '}
                  {vacation.totalDays === 1 ? 'Arbeitstag' : 'Arbeitstage'}
                </p>
                <span className="text-muted-foreground">Zeitraum</span> ·{' '}
                {formatGermanDateRange(vacation.startDate, vacation.endDate)}
                {vacation.dayPortion === 'half_day' ? ' (halbtags)' : ''}
              </>
            )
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
      )}
    >
      <TaskRow task={task} />
    </TaskPresentation>
  );
}
export function PhoneSummary({ count }: { count: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <FigureMarker family="waiting" />
      {count} zur Prüfung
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
      facts={task.reason}
    >
      {task.links.map((link) => (
        <Button variant="outline" asChild key={link.href}>
          <Link href={link.href}>{link.label}</Link>
        </Button>
      ))}
    </ListPreview>
  );
}
