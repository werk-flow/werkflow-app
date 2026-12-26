import type { ReactNode } from 'react';

import { TextLink } from '@/components/ui/text-link';
import type { SentPhotoCase } from '@/lib/photo-cases/case-page';
import { REQUEST_CLOSE_REASON_LABELS } from '@/lib/requests/types';
import { formatBerlinDateTime } from '@/lib/utils';

/** How the Anfrage of a case ended, in the words of its own page; undefined while it is open. */
export function caseOutcome({
  request,
  work,
}: Pick<SentPhotoCase, 'request' | 'work'>): { title: string; detail: ReactNode } | undefined {
  const detail = work && <TextLink href={work.href}>{work.label}</TextLink>;
  if (request.status === 'hinzugefuegt')
    return { title: 'Diese Anfrage wurde zu bestehender Arbeit hinzugefügt', detail };
  if (request.status === 'umgewandelt') return { title: 'Diese Anfrage wurde umgewandelt', detail };
  if (request.status !== 'geschlossen' || !request.closedReason) return undefined;
  return {
    title: 'Ohne Auftrag geschlossen',
    detail: (
      <>
        {REQUEST_CLOSE_REASON_LABELS[request.closedReason]}
        {request.closedAt && ` (${formatBerlinDateTime(request.closedAt)})`}
        {request.closedNote && <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{request.closedNote}</p>}
      </>
    ),
  };
}
