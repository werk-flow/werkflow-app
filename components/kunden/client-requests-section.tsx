'use client';

import { CallbackOverdueBadge, RequestStatusBadge } from '@/components/anfragen/request-badges';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';
import { requestDetailHref } from '@/lib/requests/types';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/utils';

/** What the customer has reported and nobody has closed yet. Null is a failed read. */
export function ClientRequestsSection({ requests }: { requests: OpenClientRequest[] | null }) {
  // Hidden while empty: most customers have no open Anfrage, and the history keeps the finished ones.
  if (requests?.length === 0) return null;
  return (
    <Section
      title="Offene Anfragen"
      {...(requests && { count: requests.length })}
      state={
        requests
          ? { kind: 'ready', content: <RequestRows requests={requests} /> }
          : { kind: 'failed', message: 'Die Anfragen dieses Kunden konnten nicht geladen werden' }
      }
    />
  );
}

function RequestRows({ requests }: { requests: OpenClientRequest[] }) {
  return (
    <div className="divide-y border-y">
      {requests.map((request) => (
        <RecordRow
          key={request.id}
          kind="dated"
          date={formatGermanDate(request.receivedAt)}
          title={request.summary}
          // The callback leads: a narrow row cuts the end of this line, and the promised time is what to act on.
          meta={[
            request.callbackDueAt && `Rückruf bis ${formatBerlinDateTime(request.callbackDueAt)}`,
            request.requestNumber,
          ]
            .filter(Boolean)
            .join(' · ')}
          link={{ href: requestDetailHref(request.id), prefetch: false }}
          status={
            request.callbackOverdue ? (
              <CallbackOverdueBadge />
            ) : (
              <RequestStatusBadge status={request.status} />
            )
          }
        />
      ))}
    </div>
  );
}
