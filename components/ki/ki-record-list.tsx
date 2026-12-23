'use client';

import { CalendarPlus, ChevronDown, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { TextLink } from '@/components/ui/text-link';
import { PlainButton } from '@/components/ui/plain-button';
import { Marker } from '@/components/ui/marker';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { AiToolRow } from '@/lib/ai/thread-types';
import { daysBetween } from '@/lib/calendar/job-changes';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';
import type { OrgRole } from '@/lib/roles';

const Planning = lazyDialog(() => import('./ki-planning-dialog').then((m) => m.KiPlanningDialog));
const PREVIEW = 3;

function RecordList({
  name,
  total,
  children,
}: {
  name: string;
  total: number;
  children: React.ReactElement[];
}) {
  const [expanded, setExpanded] = useState(false);
  const remaining = children.length - PREVIEW;
  return (
    <div className="rounded-lg bg-panel px-3.5 md:px-4">
      <ul aria-label={name} className="divide-y">
        {expanded ? children : children.slice(0, PREVIEW)}
      </ul>
      {!expanded && remaining > 0 && (
        <div className="border-t py-0.5">
          <PlainButton
            className="flex min-h-11 items-center gap-1 text-action font-medium text-primary-text hover:underline md:min-h-10"
            onClick={() => setExpanded(true)}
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

function Waiting({ since, today }: { since: string; today: string }) {
  const days = daysBetween(since, today);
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
}: {
  row: Matches['rows'][number];
  desktop: boolean;
  age: React.ReactNode;
}) {
  const detail = (desktop ? [row.customer, row.place] : [row.number, row.customer])
    .filter(Boolean)
    .join(' · ');
  return (
    <ListRow
      variant="plain"
      interactive
      asChild
      className={cn(
        'flex min-w-0 flex-1 items-center px-0 text-sm',
        desktop ? 'gap-3.5 py-2' : 'gap-2.5 py-2.5',
      )}
    >
      <Link href={row.href} prefetch={false}>
        {row.href === '/auftraege' && <span className="sr-only">Auftragsliste öffnen für </span>}
        {desktop && (
          <span className="max-w-40 truncate text-xs text-muted-foreground tabular-nums" title={row.number}>
            {row.number}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold" title={row.label}>
            {row.project && 'Projekt · '}
            {row.label}
          </span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
          {!desktop && age && <span className="mt-1 block">{age}</span>}
        </span>
        {desktop ? (
          age
        ) : (
          <ChevronRight className="size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </Link>
    </ListRow>
  );
}

export function KiJobList({ jobs, role }: { jobs: Matches; role: OrgRole }) {
  const desktop = useMediaQuery('(min-width: 48rem)');
  const [today, setToday] = useState(getBusinessTodayIso);
  useBusinessDayRefresh(() => setToday(getBusinessTodayIso()));
  const [selected, setSelected] = useState<string | null>(null);
  const [planned, setPlanned] = useState<ReadonlySet<string>>(() => new Set());
  const canPlan = canDoOfficeWork(role);
  const name = jobs.rows.every((row) => row.waitingSince) ? 'Aufträge ohne Termin' : 'Aufträge';
  return (
    <>
      <RecordList name={name} total={jobs.total}>
        {jobs.rows.map((row) => {
          const id = row.planningId;
          const saved = id && planned.has(id);
          const age = saved ? (
            <span role="status" className="text-xs">
              Termin wurde geplant.
            </span>
          ) : (
            row.waitingSince && <Waiting since={row.waitingSince} today={today} />
          );
          return (
            <li key={row.href + row.number} className="flex items-center gap-3.5">
              <JobLink row={row} desktop={desktop} age={age} />
              {desktop && canPlan && id && !saved && (
                <Button size="sm" variant="ghost" onClick={() => setSelected(id)}>
                  <CalendarPlus aria-hidden="true" />
                  Planen
                </Button>
              )}
            </li>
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
            if (id) setPlanned((current) => new Set(current).add(id));
            setSelected(null);
          }}
        />
      )}
    </>
  );
}
