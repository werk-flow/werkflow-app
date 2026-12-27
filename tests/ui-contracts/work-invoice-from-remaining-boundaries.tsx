import { Activity, useState } from 'react';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { OrganizationClientScope } from '@/components/organization/organization-client-scope';
import { InvoiceFromStepButton } from '@/components/rechnungen/invoice-from-step-button';
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { ContractPathname } from './service-boundaries';

function OrdinaryBannerButton() {
  const { showBanner } = useBanner();
  return (
    <button type="button" onClick={() => showBanner({ variant: 'success', message: 'Gespeichert' })}>
      Hinweis anzeigen
    </button>
  );
}

// „Alles Offene abrechnen“ on a made-up job with an order, and a saved step's „Rechnung erstellen“
// (docs/features/commercial-and-finance.md): the step and the draft answer
// through the write gate (billing-review-service-boundaries.ts and
// work-invoice-from-remaining-service-boundaries.ts). The page can be left and
// shown again, as Next keeps it (cacheComponents).
export function WorkInvoiceFromRemainingContractFixture(): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const [organization, setOrganization] = useState('organization-one');
  const shown = draft === null;
  return (
    <ContractPathname.Provider value={draft ?? '/auftraege/AUF-1'}>
      <BannerProvider>
        <OrganizationClientScope organizationId={organization}>
          <main className="space-y-4 p-4">
            <h1>Komponentenverträge</h1>
            <OrdinaryBannerButton />
            <button type="button" onClick={() => setOrganization('organization-two')}>
              Organisation wechseln
            </button>
            <button
              type="button"
              onClick={() => setDraft(shown ? (window.uiContractServices.navigation.at(-1) ?? null) : null)}
            >
              {shown ? 'Seite verlassen' : 'Zurück zur Seite'}
            </button>
            <Activity mode={shown ? 'visible' : 'hidden'}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <InvoiceFromWorkButton
                  work={{ targetType: 'job', targetId: '95600000-0000-4000-8000-000000000201' }}
                />
                <InvoiceFromStepButton
                  stepId="95600000-0000-4000-8000-000000000402"
                  kinds={['rechnung']}
                  invoices={[]}
                  disabled={false}
                />
              </div>
            </Activity>
          </main>
        </OrganizationClientScope>
      </BannerProvider>
    </ContractPathname.Provider>
  );
}
