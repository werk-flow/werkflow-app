import type { ReactElement } from 'react';
import Link from 'next/link';
import { Info } from 'lucide-react';

import { FurtherOrganizationCheckoutButton } from '@/components/organization/further-organization-checkout';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

import { CheckoutScreen, type CheckoutWords } from '../checkout-screen';

const WORDS: CheckoutWords = {
  title: 'Neue Organisation erstellen',
  lead: 'Jede Organisation hat ihr eigenes monatliches Abo.',
  icon: Info,
  heading: 'Zahlung abgebrochen',
  detail:
    'Es wurde nichts abgebucht und keine Organisation angelegt. Du kannst die Zahlung jederzeit erneut starten.',
  facts: [],
};
const BACK = 'Zurück zu WerkFlow';

/** A further organization's cancelled Checkout: nothing was charged, and it starts again here. */
export function CancelledCheckout({ adminOrganizationId }: { adminOrganizationId: string }): ReactElement {
  return (
    <CheckoutScreen words={WORDS}>
      <FurtherOrganizationCheckoutButton adminOrganizationId={adminOrganizationId} />
      <Button asChild variant="outline" className="w-full">
        <Link href="/dashboard">{BACK}</Link>
      </Button>
    </CheckoutScreen>
  );
}

export function CancelledCheckoutSkeleton(): ReactElement {
  return (
    <CheckoutScreen words={WORDS} loading>
      <ButtonSkeleton size="lg" className="w-full">
        Weiter zur Zahlung
      </ButtonSkeleton>
      <ButtonSkeleton variant="outline" className="w-full">
        {BACK}
      </ButtonSkeleton>
    </CheckoutScreen>
  );
}
