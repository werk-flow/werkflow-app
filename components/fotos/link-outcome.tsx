import { Check } from 'lucide-react';

import type { CustomerBusiness } from '@/lib/photo-cases/customer-client';
import { ALREADY_SENT } from '@/lib/photo-cases/customer-messages';
import { GuestFrame } from './guest-frame';

// The two ends of a photo link: everything arrived, or the office needs nothing any more.

export function Received({
  business,
  moved = false,
  repeated = false,
}: {
  business: CustomerBusiness;
  moved?: boolean;
  /** An earlier sending had arrived already, so what was changed since did not. */
  repeated?: boolean;
}) {
  return (
    <GuestFrame title="Alles ist angekommen" business={business} moved={moved}>
      <p role="status" className="flex gap-3 text-sm">
        <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <span>{business.name} hat Ihre Angaben. Sie können diese Seite jetzt schließen.</span>
      </p>
      {repeated && (
        <p role="status" className="text-sm">
          {ALREADY_SENT}
        </p>
      )}
    </GuestFrame>
  );
}

/** The office took back what it had asked for. What the customer wrote was not sent, and stays readable. */
export function NothingMissing({
  business,
  unsent,
  moved = false,
}: {
  business: CustomerBusiness;
  unsent: string;
  moved?: boolean;
}) {
  return (
    <GuestFrame title="Sie müssen nichts mehr schicken" business={business} moved={moved}>
      <p role="status" className="text-sm">
        {business.name} braucht nichts weiter von Ihnen. Sie können diese Seite schließen.
      </p>
      {unsent.trim() && (
        <div className="space-y-2 text-sm">
          <p>Das hatten Sie geschrieben. Es wurde nicht gesendet:</p>
          <p className="rounded-lg bg-panel p-4 whitespace-pre-wrap">{unsent.trim()}</p>
        </div>
      )}
    </GuestFrame>
  );
}
