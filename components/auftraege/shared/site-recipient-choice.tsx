'use client';

import { Building2, Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import type { BillingParty } from '@/lib/billing-parties/types';
import { readInBackground } from '@/lib/data/background-read-client';

/**
 * The Rechnungsempfänger an Einsatzort records, offered as one click beside
 * the default recipient, the Auftraggeber. Renders nothing without an
 * Einsatzort, while it reads and when the Einsatzort records none; a failed
 * read shows its retry. Once that customer is the recipient, the button stays
 * pressed, so the focus stays where the office pressed it.
 */
export function SiteRecipientChoice({
  siteId,
  chosenId,
  onChoose,
  disabled,
}: {
  siteId: string | null;
  /** The recipient the form holds now, the Auftraggeber when it follows the default. */
  chosenId: string | null;
  onChoose: (recipient: BillingParty) => void;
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
  if (!recipient) return null;
  const chosen = recipient.id === chosenId;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-auto md:h-auto min-h-11 md:min-h-7.5 max-w-full py-1.5 text-left whitespace-normal"
      aria-pressed={chosen}
      onClick={() => {
        if (!chosen) onChoose(recipient);
      }}
      disabled={disabled}
    >
      {chosen ? <Check className="text-primary-text" /> : <Building2 className="text-muted-foreground" />}
      {recipient.name} (Rechnungsempfänger am Einsatzort)
    </Button>
  );
}
