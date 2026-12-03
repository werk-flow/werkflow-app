import { useState } from 'react';
import { ClientPaymentTermsSection } from '@/components/kunden/client-payment-terms-section';
import { Button } from '@/components/ui/button';
import type { CustomerPaymentTerms } from '@/lib/invoices/customer-payment-terms';

// The customer's Zahlungsbedingungen (docs/features/customers-and-crm.md): the
// section saves through the action's stand-in
// (customer-payment-terms-service-boundaries.ts) and settles on the page's
// next render, which the spec lets land.

const organization = { paymentDueDays: 14, discountDays: null, discountBasisPoints: null };
const own = { paymentDueDays: 30, discountDays: 10, discountBasisPoints: 200 };

export function CustomerPaymentTermsContractFixture(): React.JSX.Element {
  const [terms, setTerms] = useState<CustomerPaymentTerms>({
    version: 1,
    own: null,
    organization,
    applying: organization,
  });
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      {/* The page's refresh, held until the spec lets it land. */}
      <Button variant="outline" onClick={() => setTerms({ version: 2, own, organization, applying: own })}>
        Seite aktualisieren
      </Button>
      <ClientPaymentTermsSection clientId="contract-client" archived={false} terms={terms} />
    </main>
  );
}
