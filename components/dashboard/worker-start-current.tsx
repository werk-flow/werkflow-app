import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { ArrowUpRight, MapPin, Navigation, Phone } from 'lucide-react';
import Link from 'next/link';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';
import { FieldNext } from '@/components/shared/field-record-slots';
import { LiveDot } from '@/components/ui/live-dot';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PreviewTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { currentVisitDetails, workerStartRow } from './worker-start-rows';

export function WorkerStartCurrent({ assignment }: { assignment: FieldSyncTodayAssignment }) {
  const desktop = useMediaQuery('(min-width: 48rem)');
  const { href, place } = workerStartRow(assignment);
  const { window: scheduled, route, call } = currentVisitDetails(assignment);
  return (
    <section
      className="rounded-lg bg-panel text-action wrap-anywhere"
      style={{
        paddingInline: 'clamp(calc(var(--spacing) * 4), 2.25cqw, calc(var(--spacing) * 5))',
        paddingBlock: 'clamp(calc(var(--spacing) * 4), 2cqw, calc(var(--spacing) * 4.5))',
      }}
    >
      <div
        className={cn(
          'mb-2 flex flex-wrap items-center gap-2 font-semibold',
          statusMarkColor('clockActivitySentence', 'active'),
        )}
      >
        <StatusPill domain="work" state="in_progress">
          Läuft
        </StatusPill>
        <span className="tabular-nums">Jetzt{scheduled && ` · ${scheduled}`}</span>
      </div>
      <PreviewTitle>{assignment.title}</PreviewTitle>
      {(assignment.requestedOutcome || assignment.customerName) && (
        <p className="mt-0.5">
          {[assignment.requestedOutcome, assignment.customerName].filter(Boolean).join(' · ')}
        </p>
      )}
      {place && (
        <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
          <MapPin aria-hidden size="calc(var(--spacing) * 3.75)" className="shrink-0" />
          {place}
        </p>
      )}
      {(route || call) && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {route && (
            <Button asChild variant="outline" className="flex-1">
              <a href={route}>
                <Navigation aria-hidden />
                Route
              </a>
            </Button>
          )}
          {call && (
            <Button asChild variant="outline" className="flex-1">
              <a href={call}>
                <Phone aria-hidden />
                Anrufen
              </a>
            </Button>
          )}
        </div>
      )}
      <FieldNext active={!desktop}>
        {!desktop && (
          <div className="mb-2 flex items-center gap-2 text-action text-muted-foreground">
            <LiveDot />
            <span className="truncate">Jetzt: {assignment.title}</span>
          </div>
        )}
        <Button asChild size={desktop ? 'touch' : 'form-submit'} className={desktop ? 'mt-3.5' : undefined}>
          <Link href={href} prefetch={false}>
            <ArrowUpRight aria-hidden />
            Einsatz öffnen
          </Link>
        </Button>
      </FieldNext>
    </section>
  );
}
