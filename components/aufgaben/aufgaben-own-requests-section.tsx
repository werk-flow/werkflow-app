import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Section } from '@/components/shared/section';
import Link from 'next/link';
import { StatusPill } from '@/components/ui/badge';

import type { AttentionOverview } from '@/lib/attention/types';
import { VACATION_STATUS_LABELS } from '@/lib/vacation/types';
import { formatVacationDays } from '@/lib/vacation/balance';
import { formatGermanDateRange } from '@/lib/utils';

export function AufgabenOwnRequestsSection({
  ownRequests,
}: {
  ownRequests: AttentionOverview['ownRequests'];
}) {
  const content = (
    <div className="grid gap-4">
      {ownRequests.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Urlaub beantragst du in der Zeiterfassung. Hier siehst du dann, ob er genehmigt ist.
        </p>
      ) : (
        <div className="divide-y" data-testid="attention-own-requests">
          {ownRequests.map((request) => (
            <div
              key={request.sourceId}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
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
              <StatusPill domain="vacation" state={request.status} size="sm">
                {VACATION_STATUS_LABELS[request.status]}
              </StatusPill>
            </div>
          ))}
        </div>
      )}
      <div>
        <TimeLink />
      </div>
    </div>
  );
  return (
    <Section
      title={ownRequests.length ? 'Meine Anträge' : 'Keine Urlaubsanträge von dir'}
      state={{ kind: 'ready', content }}
    />
  );
}

export function TimeLink() {
  return (
    <Button variant="outline" asChild>
      <Link href="/zeiterfassung">
        <Clock />
        Zur Zeiterfassung
      </Link>
    </Button>
  );
}
