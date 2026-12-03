'use client';

import { Building2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import type { BillingParty } from '@/lib/billing-parties/types';
import { readInBackground } from '@/lib/data/background-read-client';

/**
 * The Rechnungsempfänger an Einsatzort records, offered as one click beside
 * the default recipient, the Auftraggeber. Renders nothing without an
 * Einsatzort, while it reads, when the Einsatzort records none, and when that
 * customer is already chosen; a failed read shows its retry.
 */
export function SiteRecipientChoice({
  siteId,
  chosenId,
  onChoose,
  pickerId,
  disabled,
}: {
  siteId: string | null;
  /** The recipient the form holds now, the Auftraggeber when it follows the default. */
  chosenId: string | null;
  onChoose: (recipient: BillingParty) => void;
  /** The recipient picker, which takes the focus once the choice is applied and this button is gone. */
  pickerId: string;
  disabled: boolean;
}) {
  const read = useClientRead({
    read: (signal) => readInBackground('site-billing-recipient', { siteId: siteId ?? '' }, signal),
    deps: [siteId],
    enabled: siteId !== null,
    failureMessage: 'Der Rechnungsempfänger am Einsatzort konnte nicht geladen werden.',
  });
  if (siteId === null) return null;
  if (read.failure) return <SectionError failure={read.failure} />;
  const recipient = read.data?.recipient;
  if (!recipient || recipient.id === chosenId) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal"
      onClick={() => {
        onChoose(recipient);
        requestAnimationFrame(() => document.getElementById(pickerId)?.focus());
      }}
      disabled={disabled}
    >
      <Building2 className="text-muted-foreground" />
      {recipient.name} (Rechnungsempfänger am Einsatzort)
    </Button>
  );
}
