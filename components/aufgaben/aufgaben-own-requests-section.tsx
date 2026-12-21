import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import type { AttentionOverview } from '@/lib/attention/types';
import { VACATION_STATUS_LABELS } from '@/lib/vacation/types';
import { formatVacationDays } from '@/lib/vacation/balance';
import { formatGermanDateRange } from '@/lib/utils';

export function AufgabenOwnRequestsSection({
  ownRequests,
}: {
  ownRequests: AttentionOverview['ownRequests'];
}) {
  return (
    <AufgabenOwnRequestsFrame>
      {ownRequests.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine eigenen Urlaubsanträge."
          reason="Du hast noch keinen Urlaub beantragt."
          nextStep="Das machst du in der Zeiterfassung."
        />
      ) : (
        <Card className="gap-0 divide-y py-0" data-testid="attention-own-requests">
          {ownRequests.map((request) => (
            <div
              key={request.sourceId}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              data-own-request-source={request.sourceId}
            >
              <div className="min-w-0">
                <p className="text-sm tabular-nums">
                  {formatGermanDateRange(request.startDate, request.endDate)}
                  {request.dayPortion === 'half_day' ? ' (halbtags)' : ''}
                  {` · ${formatVacationDays(request.totalDays)}`}
                </p>
                {request.decisionReason && (
                  <p className="mt-0.5 text-xs text-muted-foreground">Grund: {request.decisionReason}</p>
                )}
              </div>
              <p className="text-sm text-muted-foreground">{VACATION_STATUS_LABELS[request.status]}</p>
            </div>
          ))}
        </Card>
      )}
    </AufgabenOwnRequestsFrame>
  );
}

/** „Meine Anträge“ and its way to the time tracking above the requests; `loading` holds the link's place. */
export function AufgabenOwnRequestsFrame({ loading, children }: { loading?: boolean; children: ReactNode }) {
  const target = cn(FIELD_WORKER_TARGET_CLASS, 'field-worker-link');
  return (
    <section className="space-y-4" aria-labelledby="meine-antraege-heading">
      <div className="flex items-center justify-between gap-2">
        <h2 id="meine-antraege-heading" className="text-sm font-semibold">
          Meine Anträge
        </h2>
        {loading ? (
          <Skeleton className={cn('text-sm', target)}>
            <span className="invisible">Zur Zeiterfassung</span>
          </Skeleton>
        ) : (
          <Link
            href="/zeiterfassung"
            className={cn('text-sm text-primary-text hover:underline', PRESS_FEEDBACK_CLASS, target)}
          >
            Zur Zeiterfassung
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
