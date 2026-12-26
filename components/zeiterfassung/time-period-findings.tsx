import Link from 'next/link';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { formatDuration } from '@/lib/time-tracking/helpers';
import {
  activityLabel,
  canFixFinding,
  FINDING_FIXER_LABELS,
  type FindingViewer,
  groupPeriodFindings,
  PERIOD_FINDING_FIXES,
  type PeriodFindingFix,
  type PeriodFindingGroup,
  personFixHref,
  personLinkLabel,
  readFindingDates,
  readRecordedTime,
} from '@/lib/time-accounts/period-finding-groups';
import { FINDING_DECISION_LABELS, FINDING_LABELS, formatMinutes } from '@/lib/time-accounts/presentation';
import type { OpenPeriodSession, TimePeriodDetail } from '@/lib/time-accounts/queries';
import { formatBerlin, formatGermanDate, formatGermanDateRange } from '@/lib/utils';
import { TimePeriodFindingDecisionForm } from './time-period-finding-decision-form';

type PeriodFinding = TimePeriodDetail['findings'][number];
type MonthDifferences = NonNullable<TimePeriodDetail['monthDifferences']>;

function FindingIcon({ severity }: { severity: string }) {
  if (severity === 'close_blocked')
    return <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />;
  if (severity === 'approval_required')
    return <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-text" />;
  return <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
}

function severityText(severity: string): string {
  if (severity === 'close_blocked') return 'Blockiert den Abschluss';
  if (severity === 'approval_required') return 'Freigabe erforderlich';
  return 'Information';
}

// A running session blocks the close in the database. It joins the card of
// its kind from the live sessions, also when the calculation predates it.
function liveSessionFinding(session: OpenPeriodSession): PeriodFinding {
  return {
    id: `live-session:${session.employeeRecordId}`,
    employeeRecordId: session.employeeRecordId,
    employeeName: session.employeeName,
    kind: session.status === 'recovery_required' ? 'recovery_session' : 'open_session',
    severity: 'close_blocked',
    explanation: { startedAt: session.startedAt },
    decision: null,
    canApprove: false,
  };
}

function isSessionFinding(finding: PeriodFinding): boolean {
  return finding.kind === 'open_session' || finding.kind === 'recovery_session';
}

function peopleCountText(findings: ReadonlyArray<Pick<PeriodFinding, 'employeeRecordId'>>): string {
  const people = new Set(findings.flatMap((finding) => finding.employeeRecordId ?? []));
  if (people.size === 0) return 'Organisation';
  return people.size === 1 ? '1 Person' : `${people.size} Personen`;
}

/** What fixes the group, a link to where when the viewer may do it, „Nur Admin“ when not. */
function FindingFixLine({ fix, viewer }: { fix: PeriodFindingFix; viewer: FindingViewer }): ReactElement {
  const canFix = canFixFinding(fix, viewer);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      {!canFix && fix.fixedBy !== 'manager' ? (
        <Badge variant="outline">{FINDING_FIXER_LABELS[fix.fixedBy]}</Badge>
      ) : null}
      <span>{fix.instruction}</span>
      {canFix && 'href' in fix.target ? (
        <Button asChild variant="outline" size="sm">
          <Link href={fix.target.href}>{fix.target.label}</Link>
        </Button>
      ) : null}
    </div>
  );
}

/** The day, time, activity and minutes of each entry the finding is about. */
function RecordedTimeEntries({ finding }: { finding: PeriodFinding }) {
  const recorded = readRecordedTime(finding.explanation);
  if (!recorded)
    return (
      <p className="text-sm text-muted-foreground">
        Bereite den Monat neu vor, um Tag und Dauer der Zeiten zu sehen.
      </p>
    );
  return (
    <div className="space-y-1 text-sm">
      <p className="text-muted-foreground">
        {recorded.entries.length === 1 ? '1 Zeit' : `${recorded.entries.length} Zeiten`} ·{' '}
        {formatDuration(recorded.minutes)}
      </p>
      <ul className="space-y-0.5 tabular-nums">
        {recorded.entries.map((entry) => (
          <li key={`${entry.startedAt}:${entry.endedAt}:${entry.activityKind}`}>
            {formatBerlin(entry.date, 'weekdayDate')} · {formatBerlin(entry.startedAt, 'time')}–
            {formatBerlin(entry.endedAt, 'time')} · {activityLabel(entry.activityKind)} ·{' '}
            {formatDuration(entry.minutes)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The facts behind one person's finding that a decision needs. */
function FindingDetail({ finding }: { finding: PeriodFinding }) {
  if (finding.kind === 'unallocated_time' || finding.kind === 'time_outside_employment')
    return <RecordedTimeEntries finding={finding} />;
  if (isSessionFinding(finding)) {
    const startedAt = finding.explanation.startedAt;
    return typeof startedAt === 'string' ? (
      <p className="text-sm text-muted-foreground">
        seit {formatBerlin(startedAt, 'shortDateTime')} · muss vor dem Abschluss beendet werden
      </p>
    ) : null;
  }
  if (finding.kind === 'positive_overtime') {
    const minutes = finding.explanation.minutes;
    return typeof minutes === 'number' ? (
      <p className="text-sm text-muted-foreground tabular-nums">{formatMinutes(minutes)}</p>
    ) : null;
  }
  // The days without a rule are the whole gap; the instruction above says how to close it.
  if (finding.kind === 'missing_policy') return null;
  const dates = readFindingDates(finding.explanation);
  return dates ? (
    <p className="text-sm text-muted-foreground">{dates.map(formatGermanDate).join(', ')}</p>
  ) : null;
}

/** Whether a person needs a row of their own: a decision, a link or facts to read. */
function needsPersonRows(
  group: PeriodFindingGroup,
  fix: PeriodFindingFix | undefined,
  viewer: FindingViewer,
) {
  if (group.severity === 'approval_required') return true;
  if (group.kind === 'time_outside_employment') return true;
  if (personLinkLabel(fix, viewer)) return true;
  if (group.findings.some(isSessionFinding)) return true;
  return group.findings.some(
    (finding) => finding.kind !== 'missing_policy' && readFindingDates(finding.explanation) !== null,
  );
}

function PersonFindingRow({
  finding,
  periodId,
  fix,
  viewer,
}: {
  finding: PeriodFinding;
  periodId: string;
  fix: PeriodFindingFix | undefined;
  viewer: FindingViewer;
}) {
  const name = finding.employeeName ?? 'Organisation';
  const linkLabel = personLinkLabel(fix, viewer);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 space-y-1 wrap-anywhere">
        <p className="font-medium">
          {name}
          {finding.decision ? (
            <span className="font-normal text-muted-foreground">
              {' '}
              · {FINDING_DECISION_LABELS[finding.decision]}
            </span>
          ) : null}
        </p>
        <FindingDetail finding={finding} />
      </div>
      {linkLabel && finding.employeeRecordId ? (
        <Button asChild variant="outline" size="sm">
          <Link href={personFixHref(finding.employeeRecordId)} aria-label={`${linkLabel}: ${name}`}>
            {linkLabel}
          </Link>
        </Button>
      ) : null}
      {finding.severity === 'approval_required' && finding.decision !== 'approved' ? (
        <TimePeriodFindingDecisionForm
          periodId={periodId}
          findingId={finding.id}
          canApprove={finding.canApprove}
        />
      ) : null}
    </li>
  );
}

/** One Prüfhinweis: what it is, how many people it affects and what to do, above the people. */
function FindingCard({
  label,
  severity,
  people,
  summary,
  instruction,
  children,
}: {
  label: string;
  severity: string;
  people: ReadonlyArray<Pick<PeriodFinding, 'employeeRecordId'>>;
  summary: string;
  instruction: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <article aria-label={label} className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <FindingIcon severity={severity} />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="font-medium">
              {label} <span className="font-normal text-muted-foreground">· {peopleCountText(people)}</span>
            </p>
            <p className="text-sm text-muted-foreground">{summary}</p>
          </div>
          {instruction}
        </div>
      </div>
      {children}
    </article>
  );
}

const DIFFERENCE_LABELS: Readonly<Record<MonthDifferences[number]['causes'][number]['cause'], string>> = {
  absence: 'Abwesenheit',
  schedule: 'Wochenplan',
  employment: 'Ein- oder Austritt',
};

/** What changed after the month was closed. The month counts it once an Admin reopens it. */
function MonthDifferencesCard({
  differences,
  viewer,
}: {
  differences: MonthDifferences;
  viewer: FindingViewer;
}): ReactElement {
  return (
    <FindingCard
      label="Angaben weichen vom Abschluss ab"
      severity="approval_required"
      people={differences}
      summary="Der Monat ist noch mit dem alten Stand dieser Tage abgeschlossen."
      instruction={
        <p className="text-sm">
          {viewer.isAdmin
            ? 'Sind spätere Monate schon abgeschlossen, öffne sie wieder. Beginne mit dem neuesten. Öffne dann diesen Monat wieder und bereite ihn für den Abschluss neu vor.'
            : 'Bitte einen Admin, den Monat wieder zu öffnen. Danach kannst du ihn neu vorbereiten, damit er abgeschlossen werden kann.'}
        </p>
      }
    >
      <ul className="divide-y border-t pt-3">
        {differences.map(({ employeeRecordId, employeeName, causes }) => (
          <li key={employeeRecordId} className="space-y-1 py-3 wrap-anywhere first:pt-0 last:pb-0">
            <p className="font-medium">{employeeName}</p>
            {causes.map(({ cause, ranges }) => (
              <p key={cause} className="text-sm text-muted-foreground">
                {DIFFERENCE_LABELS[cause]}:{' '}
                {ranges.map(({ start, end }, index) => (
                  <Fragment key={start}>
                    {index > 0 && ', '}
                    <span className="whitespace-nowrap">{formatGermanDateRange(start, end)}</span>
                  </Fragment>
                ))}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </FindingCard>
  );
}

function FindingGroupCard({
  group,
  periodId,
  viewer,
}: {
  group: PeriodFindingGroup;
  periodId: string;
  viewer: FindingViewer;
}) {
  const fix = PERIOD_FINDING_FIXES[group.kind];
  const label = FINDING_LABELS[group.kind];
  return (
    <FindingCard
      label={label}
      severity={group.severity}
      people={group.findings}
      summary={severityText(group.severity)}
      instruction={fix ? <FindingFixLine fix={fix} viewer={viewer} /> : null}
    >
      {needsPersonRows(group, fix, viewer) ? (
        <ul className="divide-y border-t pt-3">
          {group.findings.map((finding) => (
            <PersonFindingRow
              key={finding.id}
              finding={finding}
              periodId={periodId}
              fix={fix}
              viewer={viewer}
            />
          ))}
        </ul>
      ) : (
        <ul
          className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-sm"
          aria-label={`Betroffen: ${label}`}
        >
          {group.findings.map((finding) => (
            <li key={finding.id} className="min-w-0 max-w-full wrap-anywhere">
              {finding.employeeName ?? 'Organisation'}
            </li>
          ))}
        </ul>
      )}
    </FindingCard>
  );
}

/**
 * The period's Prüfhinweise: what a closed month misses first, then one
 * card per kind with the people it affects, what fixes it and where.
 */
export function TimePeriodFindings({
  periodId,
  findings,
  liveSessions,
  monthDifferences,
  viewer,
}: {
  periodId: string;
  findings: TimePeriodDetail['findings'];
  /** Running sessions the calculation has no finding for yet (the page filters them). */
  liveSessions: readonly OpenPeriodSession[];
  /** Absent for a viewer who is neither Admin nor Büro. */
  monthDifferences: TimePeriodDetail['monthDifferences'];
  viewer: FindingViewer;
}): ReactElement {
  const groups = groupPeriodFindings([...findings, ...liveSessions.map(liveSessionFinding)]);
  const hasDifferences = monthDifferences !== undefined && monthDifferences.length > 0;
  return (
    <section className="space-y-3" aria-labelledby="time-period-findings-title">
      <h3 id="time-period-findings-title" className="font-semibold">
        Prüfhinweise
      </h3>
      <div className="space-y-2">
        {hasDifferences ? <MonthDifferencesCard differences={monthDifferences} viewer={viewer} /> : null}
        {groups.length === 0 && !hasDifferences ? (
          <EmptyState
            size="compact"
            title="Keine Prüfhinweise."
            reason="Die Prüfung hat in diesem Monat nichts gefunden."
            done
          />
        ) : (
          groups.map((group) => (
            <FindingGroupCard
              key={`${group.severity}:${group.kind}`}
              group={group}
              periodId={periodId}
              viewer={viewer}
            />
          ))
        )}
      </div>
    </section>
  );
}
