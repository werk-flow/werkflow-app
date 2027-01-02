import { usePathname } from 'next/navigation';
import { useEffect, useState, type ComponentProps } from 'react';

import { StepHistory } from '@/components/auftraege/billing/billing-step-history';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { ClientInvoicesSection } from '@/components/kunden/client-invoices-section';
import { PresetCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-dialog';
import { PressNoticeList } from '@/components/rechnungen/release-queue-rows';
import { KeptRecord } from '@/components/shared/kept-record';
import { InvoiceDraft } from '@/components/rechnungen/invoice-draft';
import { InvoiceLoading } from '@/components/rechnungen/invoice-draft-skeleton';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { InvoiceWaiting } from '@/components/rechnungen/invoice-waiting';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RecordNavigation, useRecordNavigation } from '@/components/shared/record-navigation';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { CalendarOrganizationContext } from './calendar-service-boundaries';
import { answeredRead } from './invoice-editor-boundaries';
import { balance, FINAL, INSTALMENT, JOB, PLAIN } from './invoice-record-boundaries';
import { ContractPathname } from './service-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// An invoice before its issue as its page reads it: the draft of whoever issues invoices, of Büro while a
// release is required, and one that waits for that release. `issued` is the same page after the issue.

type Page = ComponentProps<typeof InvoiceDraft>;
type WaitingPage = ComponentProps<typeof InvoiceWaiting>;

const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
const DRAFT: InvoiceDetail = {
  ...PLAIN,
  id: '96000000-0000-4000-8000-000000000401',
  invoiceNumber: null,
  status: 'entwurf',
  issueDate: null,
  original: null,
  chain: [],
};
const OPEN: Page = { invoice: DRAFT, returned: null, submits: false, title: 'Rechnungsentwurf' };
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
const WAITING: WaitingPage = {
  invoice: DRAFT,
  submission: { at: '2037-11-19T08:05:00Z', byName: 'Max Mustermann' },
  title: 'Rechnungsentwurf',
  isAdmin: true,
};

const EXAMPLES = {
  draft: OPEN,
  missingDate: { ...OPEN, invoice: { ...DRAFT, serviceStart: null, serviceEnd: null } },
  submitMissingDate: { ...OPEN, submits: true, invoice: { ...DRAFT, serviceStart: null, serviceEnd: null } },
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
    submits: true,
    returned: {
      at: '2037-11-19T08:05:00Z',
      byName: 'Max Mustermann',
      note: 'Leistungszeitraum prüfen',
      releaseOff: false,
    },
  },
  final: { ...OPEN, invoice: FINAL_DRAFT, title: 'Schlussrechnung' },
  instalment: {
    ...OPEN,
    invoice: { ...INSTALMENT, id: DRAFT.id, invoiceNumber: null, status: 'entwurf', original: null },
    title: 'Abschlagsrechnung',
  },
} satisfies Record<string, Page>;

/** A Schlussrechnung whose instalment already covers it. */
const SETTLED: InvoiceDetail = {
  ...FINAL_DRAFT,
  discountDays: 7,
  discountBasisPoints: 200,
  lineNetCents: 10_000,
  taxCents: 1900,
  grossCents: 11_900,
  lines: FINAL_DRAFT.lines
    .slice(0, 1)
    .map((line) => ({ ...line, quantity: '1', unitPriceCents: 10_000, priceQuantity: 1 })),
  prepaymentSkonto: null,
  allowances: [],
  deductions: FINAL_DRAFT.deductions
    .slice(0, 1)
    .map((entry) => ({ ...entry, netCents: 10_000, taxCents: 1900 })),
  deductibleCount: 1,
};

/** The invoices that wait for their release. */
const WAITING_EXAMPLES = {
  waiting: WAITING,
  'waiting-buero': { ...WAITING, isAdmin: false },
  'waiting-final': { ...WAITING, invoice: FINAL_DRAFT, title: 'Schlussrechnung' },
  'waiting-settled': { ...WAITING, invoice: SETTLED, title: 'Schlussrechnung' },
  /** More instalments than one invoice deducts: what is left to pay stays unknown. */
  'waiting-unknown': { ...WAITING, invoice: { ...SETTLED, deductibleCount: 101 }, title: 'Schlussrechnung' },
} satisfies Record<string, WaitingPage>;

export type DraftExample =
  | keyof typeof EXAMPLES
  | keyof typeof WAITING_EXAMPLES
  | 'issued'
  | 'openers'
  | 'loading'
  | 'waiting-loading';

const isWaiting = (example: DraftExample): example is keyof typeof WAITING_EXAMPLES =>
  example in WAITING_EXAMPLES;

declare global {
  interface Window {
    uiContractDraftPath?: (path: string) => void;
    uiContractInvoiceDraft?: DraftExample;
    /**
     * Renders the page as its next read does: with another session's save, unchanged, or failed. The page's
     * own refresh, such as a retry, reads it unchanged.
     */
    uiContractDraftRead?: (read: 'newer' | 'same' | 'failed') => void;
    /** Renders a waiting invoice again for a viewer who is no Admin any more. */
    uiContractLoseAdmin?: () => void;
  }
}

/** The loading view before and after a control of the app opens the draft: that control knows its title. */
function DraftLoading({ shape }: { shape: 'form' | 'waiting' }) {
  const pathname = usePathname();
  const remember = useRecordNavigation();
  return (
    <>
      <InvoiceLoading />
      <Button onClick={() => remember?.(pathname, 'Rechnungsentwurf', shape)}>Entwurf öffnen</Button>
    </>
  );
}

/** A route change between the opening control and the invoice page, before its read answers. */
function BillingOpeners() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <InvoiceFromWorkButton work={{ targetType: 'job', targetId: '95600000-0000-4000-8000-000000000201' }} />
      <StepHistory
        disabled={false}
        onCorrectIntent={() => {}}
        onCorrect={() => {}}
        steps={[
          {
            id: '95600000-0000-4000-8000-000000000402',
            number: 1,
            correctsStepId: null,
            createdAt: '2037-09-01T00:00:00Z',
            createdBy: null,
            positions: [],
            draftKinds: ['abschlagsrechnung'],
            invoices: [
              {
                invoiceId: DRAFT.id,
                kind: DRAFT.kind,
                status: 'entwurf',
                invoiceNumber: null,
                submitted: false,
              },
              {
                invoiceId: FINAL_DRAFT.id,
                kind: FINAL_DRAFT.kind,
                status: 'entwurf',
                invoiceNumber: null,
                submitted: true,
              },
              {
                invoiceId: PLAIN.id,
                kind: PLAIN.kind,
                status: 'ausgestellt',
                invoiceNumber: PLAIN.invoiceNumber,
                submitted: false,
              },
            ],
          },
        ]}
      />
      <Button onClick={() => setOpen(true)}>Rechnung erstellen</Button>
      <PresetCreateInvoiceDialog
        open={open}
        onOpenChange={setOpen}
        preset={{
          client: { id: '95600000-0000-4000-8000-000000000301', name: 'Familie Sommer' },
          work: { kind: 'service_case', id: '95600000-0000-4000-8000-000000000302' },
        }}
      />
    </>
  );
}

/** The customer page's invoices: a draft, one that waits for its release, and an issued one. */
function CustomerOpeners() {
  return (
    <ClientInvoicesSection
      clientId="95600000-0000-4000-8000-000000000301"
      invoices={{
        entries: [
          { invoice: DRAFT, submitted: false },
          { invoice: FINAL_DRAFT, submitted: true },
          { invoice: PLAIN, submitted: false },
        ].map(({ invoice: { id, invoiceNumber, status, kind }, submitted }) => ({
          id,
          invoiceNumber,
          status,
          submitted,
          kind,
          clientName: 'Familie Sommer',
          recipientName: null,
          grossCents: 123_456,
          updatedAt: '2037-09-01T00:00:00Z',
          refersTo: null,
        })),
        total: 3,
        hasAnyInvoice: true,
        waitingCount: 1,
      }}
    />
  );
}

function DraftOpeners() {
  const [path, setPath] = useState('/rechnungen');
  useEffect(() => {
    window.uiContractDraftPath = setPath;
    return () => {
      delete window.uiContractDraftPath;
    };
  }, []);
  return (
    <ContractPathname.Provider value={path}>
      <RecordNavigation>
        {path.startsWith('/rechnungen/') ? (
          <InvoiceLoading />
        ) : path.startsWith('/kunden/') ? (
          <CustomerOpeners />
        ) : (
          <>
            <KeptRecord recordId={PLAIN.id} failed={false}>
              <IssuedInvoice />
            </KeptRecord>
            <BillingOpeners />
            <PressNoticeList
              entries={[{ id: DRAFT.id, kind: DRAFT.kind }]}
              notices={{
                failed: [
                  { id: DRAFT.id, clientName: 'Familie Frühlingsfeld', reason: 'Prüfe die Beträge.' },
                  { id: FINAL_DRAFT.id, clientName: 'Familie Winter', reason: 'Rechnung geändert.' },
                ],
                unfiled: [{ id: PLAIN.id, clientName: 'Familie Herbst' }],
              }}
            />
          </>
        )}
      </RecordNavigation>
    </ContractPathname.Provider>
  );
}

const ISSUED_PAYMENTS = answeredRead(balance(PLAIN, null));

/** An issued invoice as its page shows it. */
function IssuedInvoice() {
  return (
    <InvoiceRecord
      invoice={PLAIN}
      title="Rechnung RE-2037-101"
      payments={ISSUED_PAYMENTS}
      phone={null}
      cancelModes={['correct', 'cancel']}
      deliveries={null}
    />
  );
}

/** The invoice as another session saved it meanwhile. */
function savedElsewhere(invoice: InvoiceDetail): InvoiceDetail {
  const [line, ...lines] = invoice.lines;
  return {
    ...invoice,
    version: invoice.version + 1,
    lines: line ? [{ ...line, name: 'Meisterstunde' }, ...lines] : [],
  };
}

function WaitingRecord({ page }: { page: WaitingPage }) {
  const [isAdmin, setIsAdmin] = useState(page.isAdmin);
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(page.invoice);
  useEffect(() => {
    window.uiContractLoseAdmin = () => setIsAdmin(false);
    window.uiContractDraftRead = (next) =>
      setInvoice(
        next === 'failed' ? null : next === 'newer' ? savedElsewhere(page.invoice) : { ...page.invoice },
      );
    const refresh = () => setInvoice({ ...page.invoice });
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, [page]);
  return (
    <KeptRecord recordId={page.invoice.id} failed={invoice === null}>
      {!invoice ? <p>Keine Rechnung</p> : <InvoiceWaiting {...page} invoice={invoice} isAdmin={isAdmin} />}
    </KeptRecord>
  );
}

function DraftPage({ page, issued: initiallyIssued }: { page: Page; issued: boolean }) {
  const [issued, setIssued] = useState(initiallyIssued);
  const [read, setRead] = useState<Page | null>(page);
  useEffect(() => {
    const newer: Page = { ...page, invoice: savedElsewhere(page.invoice) };
    window.uiContractDraftRead = (next) =>
      setRead(next === 'failed' ? null : next === 'newer' ? newer : { ...page });
    const refresh = () => {
      setIssued(window.uiContractInvoiceDraft === 'issued');
      setRead({ ...page });
    };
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
          {example === 'openers' || example === 'loading' || example === 'waiting-loading' ? (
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
              {example === 'openers' ? (
                <DraftOpeners />
              ) : (
                <RecordNavigation>
                  <DraftLoading shape={example === 'loading' ? 'form' : 'waiting'} />
                </RecordNavigation>
              )}
            </OrganizationProvider>
          ) : isWaiting(example) ? (
            <WaitingRecord page={WAITING_EXAMPLES[example]} />
          ) : (
            <DraftPage page={example === 'issued' ? OPEN : EXAMPLES[example]} issued={example === 'issued'} />
          )}
        </main>
      </BannerProvider>
    </CalendarOrganizationContext.Provider>
  );
}
