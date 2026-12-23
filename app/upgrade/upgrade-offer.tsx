import type { ReactElement } from 'react';
import { CreditCard } from 'lucide-react';

import { ButtonSkeleton } from '@/components/ui/button-skeleton';

import { CheckoutScreen, type CheckoutWords } from './checkout-screen';
import { SubscribeButton } from './subscribe-button';

const WORDS: CheckoutWords = {
  title: 'WerkFlow abonnieren',
  lead: 'Schließ das Abo ab, danach legst du deine Organisation an.',
  icon: CreditCard,
  heading: 'Monatliches Abo',
  detail: 'Du zahlst sicher über Stripe.',
  facts: ['Per SEPA-Lastschrift oder Karte', 'Den Preis siehst du vor dem Abschluss'],
};

/** The subscription for an existing organization, or for a new one that the payer names afterwards. */
export function UpgradeOffer({
  organization,
}: {
  organization: { id: string; name: string } | null;
}): ReactElement {
  if (!organization)
    return (
      <CheckoutScreen words={WORDS}>
        <SubscribeButton />
      </CheckoutScreen>
    );
  return (
    <CheckoutScreen words={{ ...WORDS, lead: `Das monatliche Abo für ${organization.name}` }}>
      <SubscribeButton organizationId={organization.id} />
    </CheckoutScreen>
  );
}

export function UpgradeOfferSkeleton(): ReactElement {
  return (
    <CheckoutScreen words={WORDS} loading>
      <ButtonSkeleton size="lg" className="w-full">
        Weiter zur Zahlung
      </ButtonSkeleton>
    </CheckoutScreen>
  );
}
