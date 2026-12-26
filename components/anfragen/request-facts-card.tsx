'use client';

import { MetadataSection } from '@/components/shared/metadata-section';
import { TextLink } from '@/components/ui/text-link';
import type { WorkBillingParties } from '@/lib/billing-parties/types';
import { REQUEST_CATEGORY_LABELS, REQUEST_SOURCE_LABELS, type ClientRequest } from '@/lib/requests/types';
import { formatBerlinDateTime as formatDateTime } from '@/lib/utils';
import { CallbackOverdueBadge } from './request-badges';
// Static: a dynamic chunk would hold the page's hydration, and a press on a
// header action right after the page opens would get lost.
import { useRequestBilling } from './request-billing-rows';
import { useCallbackOverdue } from './use-callback-overdue';

interface RequestFactsCardProps {
  request: ClientRequest;
  assigneeName: string | null;
  /** The promised callback had passed when the page was read; the minute tick reads it again. */
  callbackOverdue: boolean;
  /** The request's Anlage with the number of its detail page. */
  equipment: { label: string; equipmentNumber: string } | null;
  /** Undefined: the page's read failed, and the rows read after mount. */
  billingParties: WorkBillingParties | undefined;
  /** The request is open, so its Auftraggeber and recipient can change. */
  isEditable: boolean;
  /** A refresh failed: the parties stay readable, but no new change starts. */
  isOutdated?: boolean;
}

/** Who answers for the request, by when, who pays, and how it came in. */
export function RequestFactsCard({
  request,
  assigneeName,
  callbackOverdue,
  equipment,
  billingParties,
  isEditable,
  isOutdated = false,
}: RequestFactsCardProps) {
  const isOverdue = useCallbackOverdue([request])(request, callbackOverdue);
  const billing = useRequestBilling({
    requestId: request.id,
    clientId: request.clientId,
    initialParties: billingParties,
    isEditable,
    isOutdated,
  });
  return (
    <>
      <MetadataSection
        variant="compact"
        isEditable={false}
        fields={[
          { label: 'Zuständig', value: assigneeName },
          {
            label: 'Rückruf bis',
            value: request.callbackDueAt && (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {formatDateTime(request.callbackDueAt)}
                {isOverdue && <CallbackOverdueBadge />}
              </span>
            ),
          },
          {
            label: 'Anlage',
            value: equipment && (
              <TextLink href={`/service/anlagen/${encodeURIComponent(equipment.equipmentNumber)}`}>
                {equipment.label}
              </TextLink>
            ),
          },
          ...billing.fields,
          { label: 'Kategorie', value: REQUEST_CATEGORY_LABELS[request.category] },
          { label: 'Eingang über', value: REQUEST_SOURCE_LABELS[request.source] },
          { label: 'Eingegangen', value: formatDateTime(request.receivedAt) },
        ]}
      />
      {billing.notice}
      {billing.dialog}
    </>
  );
}

/** The description keeps the lines the office wrote. */
export function RequestDescription({ children }: { children: string }) {
  return <p className="max-w-prose text-sm whitespace-pre-wrap wrap-anywhere">{children}</p>;
}
