import type { ReactNode } from 'react';

import { TextLink } from '@/components/ui/text-link';
import { REQUEST_CLOSE_REASON_LABELS } from '@/lib/requests/types';
import { formatBerlinDateTime as formatDateTime } from '@/lib/utils';
import type { RequestDetailData } from './request-detail-content';

/** How the request ended: the work it joined, the record it was converted into, or the close reason. */
export function requestOutcome({
  request,
  attachedLink,
  convertedLink,
}: Pick<RequestDetailData, 'request' | 'attachedLink' | 'convertedLink'>):
  | { title: string; detail: ReactNode }
  | undefined {
  if (attachedLink)
    return {
      title: 'Diese Anfrage wurde zu bestehender Arbeit hinzugefügt',
      detail: <TextLink href={attachedLink.href}>{attachedLink.label}</TextLink>,
    };
  if (convertedLink)
    return {
      title: 'Diese Anfrage wurde umgewandelt',
      detail: convertedLink.href ? (
        <TextLink href={convertedLink.href}>{convertedLink.label}</TextLink>
      ) : (
        convertedLink.label
      ),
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
