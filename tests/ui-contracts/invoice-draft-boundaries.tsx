import { usePathname } from 'next/navigation';
import { useEffect, useState, type ComponentProps } from 'react';

import { KeptRecord, KeptRecordRegion } from '@/components/shared/kept-record';
import { InvoiceDraft } from '@/components/rechnungen/invoice-draft';
import { InvoiceLoading } from '@/components/rechnungen/invoice-draft-skeleton';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RecordNavigation, useRecordNavigation } from '@/components/shared/record-title';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { InvoiceRelease } from '@/lib/invoices/release';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { CalendarOrganizationContext } from './calendar-service-boundaries';
import { answeredRead } from './invoice-editor-boundaries';
import { balance, FINAL, INSTALMENT, JOB, PLAIN } from './invoice-record-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// An invoice before its issue as its page reads it: the draft of whoever issues invoices, of Büro while a
// release is required, and one that waits for that release. `issued` is the same page after the issue.

type Page = ComponentProps<typeof InvoiceDraft>;

const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
const RELEASE: InvoiceRelease = { required: false, waitingCount: 0, submission: null, returned: null };
const DRAFT: InvoiceDetail = {
  ...PLAIN,
  id: '96000000-0000-4000-8000-000000000401',
  invoiceNumber: null,
  status: 'entwurf',
  issueDate: null,
  original: null,
  chain: [],
};
const OPEN: Page = { invoice: DRAFT, release: RELEASE, role: 'admin', title: 'Rechnungsentwurf' };
const FINAL_DRAFT: InvoiceDetail = {
  ...FINAL,
  id: '96000000-0000-4000-8000-000000000203',
  invoiceNumber: null,
  status: 'entwurf',
  issueDate: null,
  original: null,
  deductibleCount: 2,
  nonDeductibleCount: 1,
  nonDeductible: [
    {
      invoiceNumber: 'RE-2037-033',
      kind: 'abschlagsrechnung',
      recipientName: 'Hausverwaltung Lindenhof GmbH',
    },
  ],
  prepaymentSkonto: {
    tiers: [{ prepaymentShareBasisPoints: 3000, skontoBasisPoints: 200 }],
    conflict: false,
    workNetCents: 1_000_000,
    prepaidNetCents: 300_000,
    reached: { prepaymentShareBasisPoints: 3000, skontoBasisPoints: 200 },
    removed: false,
  },
};
const WAITING: InvoiceRelease = {
  ...RELEASE,
  required: true,
  waitingCount: 1,
  submission: { at: '2037-11-19T08:05:00Z', byName: 'Max Mustermann' },
};

const EXAMPLES = {
  draft: OPEN,
  /** Two lines without a source note, as the loading view draws them. */
  plain: {
    ...OPEN,
    invoice: {
      ...DRAFT,
      work: { ...JOB, label: 'Auftrag AUF-2037-001' },
      lines: DRAFT.lines.slice(0, 2).map((line) => ({ ...line, source: null })),
    },
  },
  empty: { ...OPEN, invoice: { ...DRAFT, lines: [], work: null } },
  long: {
    ...OPEN,
    invoice: {
      ...DRAFT,
      client: { ...DRAFT.client, name: 'Wohnungseigentümergemeinschaft'.repeat(3) },
      lines: DRAFT.lines.map((line) => ({
        ...line,
        name: 'Wärmepumpenaußeneinheit'.repeat(5),
        unitPriceCents: 99_999_999,
        quantity: '999',
      })),
    },
  },
  returned: {
    ...OPEN,
    role: 'buero',
    release: {
      ...RELEASE,
      required: true,
      returned: {
        at: '2037-11-19T08:05:00Z',
        byName: 'Max Mustermann',
        note: 'Leistungszeitraum prüfen',
        releaseOff: false,
      },
    },
  },
  final: { ...OPEN, invoice: FINAL_DRAFT, title: 'Schlussrechnung' },
  instalment: {
    ...OPEN,
    invoice: { ...INSTALMENT, id: DRAFT.id, invoiceNumber: null, status: 'entwurf', original: null },
    title: 'Abschlagsrechnung',
  },
  waiting: { ...OPEN, release: WAITING },
  'waiting-buero': { ...OPEN, role: 'buero', release: WAITING },
} satisfies Record<string, Page>;

export type DraftExample = keyof typeof EXAMPLES | 'issued' | 'loading';

declare global {
  interface Window {
    uiContractInvoiceDraft?: DraftExample;
    /**
     * Renders the page as its next read does: with another session's save, unchanged, or failed. The page's
     * own refresh, such as a retry, reads it unchanged.
     */
    uiContractDraftRead?: (read: 'newer' | 'same' | 'failed') => void;
  }
}

/** The loading view before and after a control of the app opens the draft: that control knows its title. */
function DraftLoading() {
  const pathname = usePathname();
  const remember = useRecordNavigation();
  return (
    <>
      <InvoiceLoading />
      <Button onClick={() => remember?.(pathname, 'Rechnungsentwurf', 'form')}>Entwurf öffnen</Button>
    </>
  );
}

const ISSUED_PAYMENTS = answeredRead(balance(PLAIN, null));

/** An issued invoice as its page shows it: the page test in lib/testing/fixtures proves the region around it. */
function IssuedInvoice() {
  return (
    <KeptRecordRegion>
      <InvoiceRecord
        invoice={PLAIN}
        title="Rechnung RE-2037-101"
        payments={ISSUED_PAYMENTS}
        phone={null}
        cancelModes={[]}
        deliveries={null}
      />
    </KeptRecordRegion>
  );
}

function DraftPage({ page, issued }: { page: Page; issued: boolean }) {
  const [read, setRead] = useState<Page | null>(page);
  useEffect(() => {
    const [line, ...lines] = page.invoice.lines;
    const newer: Page = {
      ...page,
      invoice: {
        ...page.invoice,
        version: page.invoice.version + 1,
        lines: line ? [{ ...line, name: 'Meisterstunde' }, ...lines] : [],
      },
    };
    window.uiContractDraftRead = (next) =>
      setRead(next === 'failed' ? null : next === 'newer' ? newer : { ...page });
    const refresh = () => setRead({ ...page });
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, [page]);
  return (
    <KeptRecord recordId={page.invoice.id} failed={read === null}>
      {!read ? <p>Keine Rechnung</p> : issued ? <IssuedInvoice /> : <InvoiceDraft {...read} />}
    </KeptRecord>
  );
}

export function InvoiceDraftContractFixture() {
  const example = window.uiContractInvoiceDraft ?? 'draft';
  return (
    <CalendarOrganizationContext.Provider value={ORGANIZATION_ID}>
      <BannerProvider>
        <main>
          {example === 'loading' ? (
            <OrganizationProvider
              initialMemberships={[
                {
                  orgId: ORGANIZATION_ID,
                  name: 'Musterbetrieb Haustechnik GmbH',
                  uniqueCode: ORGANIZATION_ID,
                  role: 'admin',
                  joinedAt: '2037-09-01T00:00:00Z',
                },
              ]}
              initialActiveOrgId={ORGANIZATION_ID}
              initialActiveOrgCookieNeedsSync={false}
            >
              <RecordNavigation>
                <DraftLoading />
              </RecordNavigation>
            </OrganizationProvider>
          ) : (
            <DraftPage page={example === 'issued' ? OPEN : EXAMPLES[example]} issued={example === 'issued'} />
          )}
        </main>
      </BannerProvider>
    </CalendarOrganizationContext.Provider>
  );
}
