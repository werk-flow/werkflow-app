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

const Planning = lazyDialog(() => import('./ki-planning-dialog').then((m) => m.KiPlanningDialog));
const PREVIEW = 3;

function RecordList({
  name,
  total,
  desktop,
  children,
}: {
  name: string;
  total: number;
  desktop: boolean;
  children: React.ReactElement[];
}) {
  const [expanded, setExpanded] = useState(false);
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
}: {
  row: Matches['rows'][number];
  desktop: boolean;
  age: React.ReactNode;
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

export function KiJobList({
  jobs,
  role,
  answeredAt,
}: {
  jobs: Matches;
  role: OrgRole;
  answeredAt: string | undefined;
}) {
  const desktop = useMediaQuery('(min-width: 48rem)');
  const answeredOn = answeredAt && formatBerlinLocalDate(answeredAt);
  const [selected, setSelected] = useState<string | null>(null);
  const [planned, setPlanned] = useState<ReadonlySet<string>>(() => new Set());
  const canPlan = canDoOfficeWork(role);
  const name = jobs.rows.every((row) => row.waitingSince) ? 'Aufträge ohne Termin' : 'Aufträge';
  return (
    <>
      <RecordList name={name} total={jobs.total} desktop={desktop}>
        {jobs.rows.map((row) => {
          const id = row.planningId;
          const saved = id && planned.has(id);
          const age = saved ? (
            <span role="status" className="text-xs">
              Termin wurde geplant.
            </span>
          ) : (
            row.waitingSince && answeredOn && <Waiting since={row.waitingSince} answeredOn={answeredOn} />
          );
          return (
            <ListRow
              asChild
              variant="plain"
              key={row.href + row.number}
              className="flex items-center gap-1.5 p-0"
            >
              <li>
                <JobLink row={row} desktop={desktop} age={age} />
                {desktop && canPlan && id && !saved && (
                  <Button
                    className="relative -right-2"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelected(id)}
                  >
                    <CalendarPlus aria-hidden="true" />
                    Planen
                  </Button>
                )}
              </li>
            </ListRow>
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
