'use client';

import { CalendarPlus, ChevronDown, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { TextLink } from '@/components/ui/text-link';
import { PlainButton } from '@/components/ui/plain-button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { Marker } from '@/components/ui/marker';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { AiToolRow } from '@/lib/ai/thread-types';
import { daysBetween } from '@/lib/calendar/job-changes';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';
import type { OrgRole } from '@/lib/roles';
import type { ShownEntry } from './ki-timeline';

const Planning = lazyDialog(() => import('./ki-planning-dialog').then((m) => m.KiPlanningDialog));
const PREVIEW = 3;

function RecordList({
  name,
  total,
  desktop,
  expanded,
  onExpand,
  children,
}: {
  name: string;
  total: number;
  desktop: boolean;
  expanded: boolean;
  onExpand: () => void;
  children: React.ReactElement[];
}) {
  const remaining = children.length - PREVIEW;
  return (
    <div className={cn('rounded-lg bg-panel px-3.5 md:px-4', desktop && 'py-0.5')}>
      <ul aria-label={name} className="divide-y">
        {expanded ? children : children.slice(0, PREVIEW)}
      </ul>
      {!expanded && remaining > 0 && (
        <div className="border-t py-0.5">
          <PlainButton
            className="flex min-h-11 items-center gap-1 text-action font-medium text-primary-text hover:underline md:min-h-10"
            onClick={onExpand}
          >
            {remaining === 1 ? '1 weiteren anzeigen' : `${remaining} weitere anzeigen`}{' '}
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </PlainButton>
        </div>
      )}
      {total > children.length && (
        <p className="border-t py-2 text-xs text-muted-foreground">
          {expanded ? children.length : Math.min(PREVIEW, children.length)} von {total} Treffern.{' '}
          <TextLink href="/auftraege" prefetch={false}>
            Zur Auftragsliste
          </TextLink>
        </p>
      )}
    </div>
  );
}

function Waiting({ since, answeredOn }: { since: string; answeredOn: string }) {
  const days = daysBetween(since, answeredOn);
  const age = days <= 0 ? 'seit heute' : days === 1 ? 'seit einem Tag' : `seit ${days} Tagen`;
  return days >= 3 ? (
    <Marker name="undated">{age}</Marker>
  ) : (
    <span className="whitespace-nowrap text-xs text-muted-foreground">{age}</span>
  );
}

type Matches = NonNullable<AiToolRow['jobs']>;

function JobLink({
  row,
  desktop,
  age,
  focusKey,
}: {
  row: Matches['rows'][number];
  desktop: boolean;
  age: React.ReactNode;
  focusKey: string | undefined;
}) {
  const [hovered, setHovered] = useState(false);
  const detail = (desktop ? [row.customer, row.place] : [row.number, row.customer])
    .filter(Boolean)
    .join(' · ');
  return (
    <Link
      className={cn(
        'flex min-w-0 flex-1 items-center gap-3.5 text-sm focus-surface',
        desktop ? 'py-2' : 'py-2.5',
        PRESS_FEEDBACK_CLASS,
      )}
      href={row.href}
      data-focus-key={focusKey}
      prefetch={false}
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
    >
      {row.href === '/auftraege' && <span className="sr-only">Auftragsliste öffnen für </span>}
      {desktop && (
        <span className="max-w-40 truncate text-xs text-muted-foreground tabular-nums" title={row.number}>
          {row.number}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn('block truncate font-semibold leading-normal', hovered && 'text-primary-text')}
          title={row.label}
        >
          {row.project && 'Projekt · '}
          {row.label}
        </span>
        {detail && (
          <span className="block truncate text-xs text-muted-foreground tabular-nums" title={detail}>
            {detail}
          </span>
        )}
        {!desktop && age && <span className="mt-0.5 block">{age}</span>}
      </span>
      {desktop ? (
        age
      ) : (
        <ChevronRight className="-mx-1 size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
    </Link>
  );
}

function JobRow({
  row,
  desktop,
  answeredOn,
  planned,
  focusKey,
  onPlan,
}: {
  row: Matches['rows'][number];
  desktop: boolean;
  answeredOn: string | undefined;
  planned: boolean;
  /** Names the job's link, where focus returns once saving this job's plan removed the button. */
  focusKey: string | undefined;
  onPlan: (() => void) | null;
}) {
  const age = planned ? (
    <span role="status" className="text-xs">
      Termin wurde geplant.
    </span>
  ) : (
    row.waitingSince && answeredOn && <Waiting since={row.waitingSince} answeredOn={answeredOn} />
  );
  return (
    <ListRow asChild variant="plain" className="flex items-center gap-1.5 p-0">
      <li>
        <JobLink row={row} desktop={desktop} age={age} focusKey={focusKey} />
        {desktop && onPlan && !planned && (
          <Button
            className="relative -right-2"
            size="sm"
            variant="ghost"
            data-focus-return={focusKey}
            onClick={onPlan}
          >
            <CalendarPlus aria-hidden="true" />
            Planen
          </Button>
        )}
      </li>
    </ListRow>
  );
}

/**
 * What the timeline keeps for its rows while they are out of view (KiTimeline). A job list keeps there, under
 * its tool row's key, that it is expanded and which jobs were planned from it.
 */
type KeptRows = { opened: ReadonlySet<string>; onToggle: (key: string) => void };

function KiJobList({
  rowKey,
  jobs,
  role,
  answeredAt,
  opened,
  onToggle,
}: KeptRows & {
  rowKey: string;
  jobs: Matches;
  role: OrgRole;
  answeredAt: string | undefined;
}) {
  const desktop = useMediaQuery('(min-width: 48rem)');
  const answeredOn = answeredAt && formatBerlinLocalDate(answeredAt);
  const [selected, setSelected] = useState<string | null>(null);
  const listKey = `${rowKey}:jobs`;
  const jobKey = (id: string): string => `${listKey}:${id}`;
  const canPlan = canDoOfficeWork(role);
  const name = jobs.rows.every((row) => row.waitingSince) ? 'Aufträge ohne Termin' : 'Aufträge';
  return (
    <>
      <RecordList
        name={name}
        total={jobs.total}
        desktop={desktop}
        expanded={opened.has(listKey)}
        onExpand={() => onToggle(listKey)}
      >
        {jobs.rows.map((row) => {
          const id = row.planningId;
          return (
            <JobRow
              key={row.href + row.number}
              row={row}
              desktop={desktop}
              answeredOn={answeredOn}
              planned={id !== undefined && opened.has(jobKey(id))}
              focusKey={id && jobKey(id)}
              onPlan={canPlan && id ? () => setSelected(id) : null}
            />
          );
        })}
      </RecordList>
      {canPlan && selected && (
        <Planning.Dialog
          open
          jobId={selected}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          onSaved={(id) => {
            // A further visit for a job already planned here keeps its confirmation.
            if (id && !opened.has(jobKey(id))) onToggle(jobKey(id));
            setSelected(null);
          }}
        />
      )}
    </>
  );
}

/** The jobs each search of a turn found, below its finished answer. */
export function KiJobLists({
  work,
  ...list
}: Omit<React.ComponentProps<typeof KiJobList>, 'rowKey' | 'jobs'> & {
  work: readonly ShownEntry[] | undefined;
}) {
  return work
    ?.flatMap((item) => (item.role === 'checks' ? item.rows : item.role === 'tool' ? [item] : []))
    .map((row) =>
      row.status === 'complete' && row.outcome === 'ok' && row.jobs ? (
        <KiJobList key={row.key} rowKey={row.key} jobs={row.jobs} {...list} />
      ) : null,
    );
}
