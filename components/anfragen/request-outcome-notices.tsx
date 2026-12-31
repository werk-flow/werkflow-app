import type { ReactNode } from 'react';

import { TextLink } from '@/components/ui/text-link';
import { REQUEST_CLOSE_REASON_LABELS } from '@/lib/requests/types';
import { formatBerlinDateTime as formatDateTime } from '@/lib/utils';
import type { RequestDetailData } from './request-detail-content';

/** How the request ended: the work it joined, the record it was converted into, or the close reason. */
export function requestOutcome({
  request,
  work,
}: Pick<RequestDetailData, 'request' | 'work'>): { title: string; detail: ReactNode } | undefined {
  if (work)
    return {
      title:
        request.status === 'hinzugefuegt'
          ? 'Diese Anfrage wurde zu bestehender Arbeit hinzugefügt'
          : 'Diese Anfrage wurde umgewandelt',
      detail: work.href ? <TextLink href={work.href}>{work.label}</TextLink> : work.label,
    };
  if (request.status !== 'geschlossen' || !request.closedReason) return undefined;
  return {
    title: 'Ohne Auftrag geschlossen',
    detail: (
      <>
        {REQUEST_CLOSE_REASON_LABELS[request.closedReason]}
        {request.closedAt ? ` (${formatDateTime(request.closedAt)})` : ''}
        {request.closedNote && <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{request.closedNote}</p>}
      </>
    ),
  };
}
