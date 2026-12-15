import { StatusPill } from '@/components/ui/badge';
import { DISPATCH_RECIPIENT_STATE_LABELS, type DispatchRecipientView } from '@/lib/dispatch/types';

export function RecipientChips({ recipients }: { recipients: DispatchRecipientView[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {recipients.map((recipient) => (
        <span
          key={recipient.employeeRecordId}
          className="inline-flex"
          data-recipient-state={recipient.state}
          title={`${recipient.displayName}: ${DISPATCH_RECIPIENT_STATE_LABELS[recipient.state]}${
            recipient.challengeReason ? ` – ${recipient.challengeReason}` : ''
          }`}
        >
          <StatusPill domain="dispatchRecipient" state={recipient.state} size="xs" wrap>
            <span className="font-normal">
              {recipient.displayName} · {DISPATCH_RECIPIENT_STATE_LABELS[recipient.state]}
            </span>
          </StatusPill>
        </span>
      ))}
    </div>
  );
}
