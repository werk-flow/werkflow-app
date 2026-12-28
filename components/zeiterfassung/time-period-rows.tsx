import { AlertTriangle, Info } from 'lucide-react';
import { ListRow } from '@/components/ui/list-row';
import { Marker } from '@/components/ui/marker';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  PERIOD_FINDING_FIXES,
  TIME_ACCOUNT_RULES,
  type PeriodFindingGroup,
} from '@/lib/time-accounts/period-finding-groups';
import { FINDING_LABELS } from '@/lib/time-accounts/presentation';
import type { ReactNode } from 'react';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';

export function PeriodExportRow({ children }: { children: ReactNode }) {
  return (
    <ListRow variant="result" className="space-y-2 first:pt-0">
      {children}
    </ListRow>
  );
}

export function PeriodNumbers({ rows }: { rows: { label: string; value?: ReactNode }[] }) {
  return (
    <dl className="grid gap-1 text-sm tabular-nums">
      {rows.map(({ label, value }) => (
        <div key={label} className="flex items-start justify-between gap-3">
          <dt className="min-w-0 wrap-anywhere text-muted-foreground">{label}</dt>
          <dd className="text-right">{value ?? <Skeleton className="h-5 w-16" />}</dd>
        </div>
      ))}
    </dl>
  );
}
export function DecisionRow({ field, children }: { field: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="w-50 max-md:w-full">{field}</div>
      <div className="grid w-full grid-cols-2 gap-2 md:w-auto">{children}</div>
    </div>
  );
}

export function FindingList({ children }: { children: ReactNode }) {
  return <div className="grid gap-4.5">{children}</div>;
}
export function FindingGroup({
  label,
  icon,
  title,
  summary,
  instruction,
  children,
}: {
  label?: string;
  icon: ReactNode;
  title: ReactNode;
  summary: ReactNode;
  instruction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article aria-label={label} className="space-y-3 border-b pb-4 last:border-0 last:pb-0">
      <div className="flex items-start gap-3">
        {icon}
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="font-semibold">{title}</p>
            <p className="text-sm text-muted-foreground">{summary}</p>
          </div>
          {instruction}
        </div>
      </div>
      <div className="md:pl-8.5">{children}</div>
    </article>
  );
}
export function FixLine({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">{children}</div>;
}
export function PersonRow({ children }: { children: ReactNode }) {
  return <li className="flex min-h-13 flex-wrap items-start justify-between gap-3 py-2">{children}</li>;
}
function findingPlaceholderLine(text: string) {
  return (
    <span {...skeletonProps('block w-fit max-w-full')}>
      <span className="invisible">{text}</span>
    </span>
  );
}
export function FindingPlaceholders() {
  const icon = <Skeleton className="size-5.5 shrink-0 rounded-full" />;
  return (
    <FindingList>
      <FindingGroup
        icon={icon}
        title={findingPlaceholderLine(FINDING_LABELS.missing_opening_balance + ' · 1 Person')}
        summary={findingPlaceholderLine('Blockiert den Abschluss')}
        instruction={
          <FixLine>
            {findingPlaceholderLine(PERIOD_FINDING_FIXES.missing_opening_balance?.instruction ?? '')}
            <ButtonSkeleton size="sm" variant="outline">
              {TIME_ACCOUNT_RULES.label}
            </ButtonSkeleton>
          </FixLine>
        }
      >
        <div className="text-sm">{findingPlaceholderLine('Jonas Muster')}</div>
      </FindingGroup>
      <FindingGroup
        icon={icon}
        title={findingPlaceholderLine(FINDING_LABELS.unallocated_time + ' · 1 Person')}
        summary={findingPlaceholderLine('Freigabe erforderlich')}
      >
        <ul>
          <PersonRow>
            <PersonDetails>
              <div>{findingPlaceholderLine('Anna Beispiel')}</div>
              <EntryList
                summary={findingPlaceholderLine('4 Zeiten · 5 Std.')}
                toggle={
                  <ButtonSkeleton size="sm" variant="outline">
                    Alle anzeigen
                  </ButtonSkeleton>
                }
              >
                {[0, 1, 2].map((key) => (
                  <li key={key}>
                    {findingPlaceholderLine('Mo., 02.11.2026 · 07:00–08:15 · Arbeit · 1 Std. 15 Min.')}
                  </li>
                ))}
              </EntryList>
            </PersonDetails>
            <DecisionRow
              field={
                <div className="space-y-1">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-11 w-full md:h-9" />
                </div>
              }
            >
              <ButtonSkeleton variant="outline">
                <svg />
                Freigeben
              </ButtonSkeleton>
              <ButtonSkeleton variant="outline">Ablehnen</ButtonSkeleton>
            </DecisionRow>
          </PersonRow>
        </ul>
      </FindingGroup>
    </FindingList>
  );
}

export function PersonDetails({ children }: { children: ReactNode }) {
  return <div className="min-w-0 space-y-1 wrap-anywhere">{children}</div>;
}
export function DifferenceRow({ children }: { children: ReactNode }) {
  return <li className="space-y-1 py-3 wrap-anywhere first:pt-0 last:pb-0">{children}</li>;
}
export function AffectedPeople({
  label,
  findings,
}: {
  label: string;
  findings: PeriodFindingGroup['findings'];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={`Betroffen: ${label}`}>
      {findings.map((finding) => (
        <li key={finding.id} className="min-w-0 max-w-full wrap-anywhere">
          {finding.employeeName ?? 'Organisation'}
        </li>
      ))}
    </ul>
  );
}
export function EntryList({
  summary,
  children,
  toggle,
}: {
  summary: ReactNode;
  children: ReactNode;
  toggle: ReactNode;
}) {
  return (
    <div className="text-sm">
      {summary}
      <ul className="mt-1 space-y-0.5 tabular-nums">{children}</ul>
      {toggle && <div className="mt-2">{toggle}</div>}
    </div>
  );
}
export function FindingIcon({ severity }: { severity: string }) {
  if (severity === 'close_blocked' || severity === 'approval_required')
    return (
      <Marker family={severity === 'close_blocked' ? 'problem' : 'waiting'} glyph={AlertTriangle}>
        {null}
      </Marker>
    );
  return (
    <span className="flex w-5.5 shrink-0 justify-center">
      <Info aria-hidden="true" className="mt-0.5 size-4 text-muted-foreground" />
    </span>
  );
}
