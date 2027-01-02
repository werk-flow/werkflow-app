import { useEffect, useMemo, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { lazyCreateInvoiceDialog } from '@/components/rechnungen/create-invoice-loader';
import { InvoiceDeliverySection, useInvoiceSend } from '@/components/rechnungen/invoice-delivery';
import { InvoiceEditor } from '@/components/rechnungen/invoice-editor';
import { InvoicesContent } from '@/components/rechnungen/invoices-content';
import { parseInvoiceListQuery } from '@/lib/invoices/list-page';
import { useSearchParams } from './list-navigation-service-boundaries';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { InvoiceSettingsPage } from '@/components/settings/invoice-settings';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { DeliveryEntry, DeliveryList } from '@/lib/delivery/delivery-types';
import type { InvoiceNumbering, InvoiceSettings } from '@/lib/invoices/settings';
import type { InvoiceDetail, InvoiceListEntry } from '@/lib/invoices/types';
import { CalendarOrganizationContext } from './calendar-service-boundaries';

// The invoice editor, the invoice settings form and an issued or cancelled
// invoice's „Versand“. The spec renders a newer read of the page as a refresh
// would: the invoice issued, or the settings in a new Berlin year. „Versand“
// is also server-rendered and hydrated, as the invoice page does.
declare global {
  interface Window {
    uiContractDeposit?: 'empty' | 'prefilled';
    /** Renders the page again as after another session issued the invoice as RE-2037-001. */
    uiContractInvoiceIssuedElsewhere: (() => void) | null;
    /** Renders the settings page again as read after New Year's midnight: the series restarts at 1. */
    uiContractInvoiceSettingsNewYear: (() => void) | null;
    /** Renders the settings page again as after the Admin added an active series, „Kundendienst <n>“. */
    uiContractInvoiceSeriesAdded: (() => void) | null;
    /** Renders the settings page again as read with these series or kinds. */
    uiContractInvoiceNumbering: ((change: Partial<InvoiceNumbering>) => void) | null;
    /** Renders the settings page again as read with these terms, version or release. */
    uiContractInvoiceSettings: ((change: Partial<InvoiceSettings>) => void) | null;
    /** Renders it again after a refresh whose read failed, or worked again; `from` opens the page anew. */
    uiContractInvoiceReadFails: ((failed: boolean, from?: string) => void) | null;
    /** Renders the settings page for Büro, who reads it. */
    uiContractInvoiceSettingsAsOffice: (() => void) | null;
    /**
     * Renders „Versand“ again as read after the retry: one more attempt, refused by the provider. On a
     * record, as read after its first send, after a read that failed, or after another session's cancel.
     */
    uiContractDeliveryRefresh: ((read?: 'failed' | 'cancelled' | 'resent') => void) | null;
    /** Hydrates the server-rendered draft, as its script does once it has loaded. */
    uiContractHydrateEditor: (() => void) | null;
    /** What React reported while it hydrated the server-rendered „Versand“, such as a mismatch. */
    uiContractHydrationErrors: string[];
  }
}

const LINE = {
  name: 'Heizkörper tauschen',
  description: '',
  quantity: '1',
  unit: 'piece',
  unitPriceCents: 18_000,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  netCents: 18_000,
  source: null,
} as const;

const DRAFT: InvoiceDetail = {
  id: '96000000-0000-4000-8000-000000000001',
  invoiceNumber: null,
  status: 'entwurf',
  kind: 'rechnung',
  instalments: [],
  instalmentCount: 0,
  deductions: [],
  nonDeductible: [],
  nonDeductibleCount: 0,
  allowances: [],
  prepaymentSkonto: null,
  deductibleCount: 0,
  version: 1,
  issueDate: null,
  original: null,
  cancels: null,
  cancellationReason: null,
  chain: [],
  serviceStart: '2037-11-02',
  serviceEnd: '2037-11-02',
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  orderReference: '',
  buyerReference: '',
  openingText: '',
  closingText: '',
  lineNetCents: 18_000,
  taxCents: 3420,
  grossCents: 21_420,
  client: { id: '94000000-0000-4000-8000-000000000001', name: 'Hausverwaltung Lindenhof GmbH' },
  recipient: {
    id: '94000000-0000-4000-8000-000000000001',
    name: 'Hausverwaltung Lindenhof GmbH',
    address: 'Hofweg 1, 10117 Berlin',
  },
  work: null,
  lines: [LINE],
};

const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
const SERIES_ID = '00000000-0000-4000-8000-0000000000a1';
const STANDARD = {
  id: SERIES_ID,
  name: 'Standard',
  numberPrefix: 'RE-',
  numberWithYear: true,
  numberMinDigits: 3,
  nextNumber: 57,
  nextInvoiceNumber: 'RE-2037-057',
  numbersFixed: false,
  active: true,
  version: 1,
};
const NUMBERING: InvoiceNumbering = {
  series: [STANDARD],
  kinds: {
    rechnung: SERIES_ID,
    anzahlungsrechnung: SERIES_ID,
    abschlagsrechnung: SERIES_ID,
    schlussrechnung: SERIES_ID,
  },
  numberYear: 2037,
};

const TERMS: InvoiceSettings = {
  version: 3,
  paymentDueDays: 14,
  discountDays: null,
  discountBasisPoints: null,
  releaseRequired: false,
};

export function InvoiceEditorContractFixture(): React.JSX.Element {
  const [invoice, setInvoice] = useState<InvoiceDetail>(() => {
    const deposit = window.uiContractDeposit;
    if (!deposit) return DRAFT;
    const filled = deposit === 'prefilled';
    return {
      ...DRAFT,
      kind: 'anzahlungsrechnung',
      work: { kind: 'job', label: 'AUF-2037-1 Montage', href: '/auftraege/AUF-2037-1' },
      lines: filled
        ? [
            {
              ...LINE,
              name: 'Anzahlung 30 % gemäß Angebot ANG-2037-001',
              unit: 'flat_rate',
              unitPriceCents: 3001,
              netCents: 3001,
            },
          ]
        : [],
      lineNetCents: filled ? 3001 : 0,
      taxCents: filled ? 570 : 0,
      grossCents: filled ? 3571 : 0,
    };
  });
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    window.uiContractInvoiceIssuedElsewhere = () =>
      setInvoice({
        ...DRAFT,
        status: 'ausgestellt',
        version: 2,
        invoiceNumber: 'RE-2037-001',
        issueDate: '2037-11-20',
      });
  }, []);
  return (
    <CalendarOrganizationContext.Provider value="00000000-0000-4000-8000-000000000001">
      <BannerProvider>
        <main>
          <h1>Komponentenverträge</h1>
          <Button onClick={() => setCreating(true)}>Rechnung erstellen</Button>
          <lazyCreateInvoiceDialog.Dialog
            open={creating}
            onOpenChange={setCreating}
            preset={{ client: DRAFT.client, work: { kind: 'job', id: 'job-1' } }}
          />
          {invoice.status === 'entwurf' ? (
            <InvoiceEditor invoice={invoice} />
          ) : (
            <InvoiceRecord
              invoice={invoice}
              title="Rechnung RE-2037-001"
              cancelModes={[]}
              phone={null}
              payments={answeredRead(null)}
              deliveries={null}
            />
          )}
        </main>
      </BannerProvider>
    </CalendarOrganizationContext.Provider>
  );
}

/** Server-renders the draft's editor and leaves it without its script until the spec hydrates it. */
export function mountInvoiceEditorHydration(root: HTMLElement): void {
  const page = (
    <BannerProvider>
      <main>
        <InvoiceEditor invoice={DRAFT} />
      </main>
    </BannerProvider>
  );
  root.innerHTML = renderToString(page);
  window.uiContractHydrateEditor = () => hydrateRoot(root, page);
}

const LISTED: InvoiceListEntry = {
  id: '96000000-0000-4000-8000-000000000011',
  invoiceNumber: 'RE-2037-004',
  status: 'ausgestellt',
  submitted: false,
  kind: 'rechnung',
  clientName: 'Familie Sommer',
  recipientName: null,
  grossCents: -11_662,
  updatedAt: '2037-11-20T09:00:00Z',
  refersTo: { kind: 'storno', invoiceNumber: 'RE-2037-003' },
};
const LONG_NUMBERS: InvoiceListEntry[] = [
  {
    ...LISTED,
    id: '96000000-0000-4000-8000-000000000012',
    invoiceNumber: 'WERKFLOW-HAMBURG-RE-2026-0000000001',
    grossCents: 1_234_567,
    refersTo: null,
  },
  {
    ...LISTED,
    id: '96000000-0000-4000-8000-000000000013',
    invoiceNumber: null,
    status: 'entwurf',
    refersTo: { kind: 'korrektur', invoiceNumber: 'SHK-HAMBURG-2026-000001' },
  },
];

/** The invoice list with an ordinary row; the button adds rows with long invoice numbers. */
export function InvoiceListContractFixture(): React.JSX.Element {
  const [long, setLong] = useState(false);
  const [listed, setListed] = useState(LISTED);
  const query = parseInvoiceListQuery(Object.fromEntries(useSearchParams()));
  const entries = query.status === 'storniert' ? [] : long ? [listed, ...LONG_NUMBERS] : [listed];
  return (
    <main className="px-4">
      <h1>Komponentenverträge</h1>
      <button onClick={() => setLong(true)}>Lange Nummern zeigen</button>
      <button
        onClick={() =>
          setListed(({ updatedAt }) => ({
            ...LISTED,
            recipientName: 'Umbenannte Hausverwaltung',
            updatedAt: new Date(Date.parse(updatedAt) + 60_000).toISOString(),
          }))
        }
      >
        Rechnung ändern
      </button>
      <BannerProvider>
        <InvoicesContent
          isAdmin
          query={query}
          page={{ entries, total: entries.length, hasAnyInvoice: true, waitingCount: 2 }}
        />
      </BannerProvider>
    </main>
  );
}

export function InvoiceSettingsContractFixture(): React.JSX.Element {
  const [numbering, setNumbering] = useState(NUMBERING);
  const [settings, setSettings] = useState(TERMS);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState('');
  const [canEdit, setCanEdit] = useState(true);
  useEffect(() => {
    window.uiContractInvoiceNumbering = (change) => setNumbering((current) => ({ ...current, ...change }));
    window.uiContractInvoiceSettings = (change) => setSettings((current) => ({ ...current, ...change }));
    window.uiContractInvoiceReadFails = (next, from = '') => {
      setFailed(next);
      setOpened(from);
    };
    window.uiContractInvoiceSettingsAsOffice = () => setCanEdit(false);
    window.uiContractInvoiceSettingsNewYear = () =>
      setNumbering({
        ...NUMBERING,
        numberYear: 2038,
        series: [{ ...STANDARD, nextNumber: 1, nextInvoiceNumber: 'RE-2038-001' }],
      });
    window.uiContractInvoiceSeriesAdded = () =>
      setNumbering((current) => {
        const count = current.series.length;
        return {
          ...current,
          series: [
            ...current.series,
            {
              ...STANDARD,
              id: `00000000-0000-4000-8000-0000000000b${count}`,
              name: `Kundendienst ${count}`,
              numberPrefix: `KD${count}-`,
              nextInvoiceNumber: `KD${count}-2037-057`,
            },
          ],
        };
      });
  }, []);
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role: 'admin',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main>
          <h1>Komponentenverträge</h1>
          <InvoiceSettingsPage
            key={opened}
            organizationId={ORGANIZATION_ID}
            read={failed ? null : { ...settings, numbering }}
            canEdit={canEdit}
          />
        </main>
      </OrganizationProvider>
    </BannerProvider>
  );
}

const HOUR = 60 * 60 * 1000;

/** `entries` as the page reads them; each of the `hidden` older ones took one attempt. */
export const deliveryList = (entries: DeliveryEntry[], hidden = 0): DeliveryList => ({
  total: entries.length + hidden,
  attempts: entries.reduce((sum, entry) => sum + entry.attempts, hidden),
  entries,
});

/**
 * One sent email, one failed email whose retry window is open, and one whose
 * first attempt went unanswered before a retry failed and the window closed.
 */
export const DELIVERIES = deliveryList([
  {
    id: '98000000-0000-4000-8000-000000000003',
    channel: 'email',
    state: 'failed',
    recipient: 'verwaltung@lindenhof.example',
    subject: 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH',
    note: '',
    attempts: 2,
    failureCode: 'email_provider_503',
    outcomeUnknown: true,
    createdAt: '2037-11-21T10:00:00.000Z',
    sentAt: null,
    createdBy: 'Erika Musterfrau',
    retryFrom: null,
    retryUntil: null,
  },
  {
    id: '98000000-0000-4000-8000-000000000002',
    channel: 'email',
    state: 'failed',
    recipient: 'buchhaltung@lindenhof.example',
    subject: 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH',
    note: '',
    attempts: 1,
    failureCode: 'email_provider_503',
    outcomeUnknown: false,
    createdAt: '2037-11-21T09:30:00.000Z',
    sentAt: null,
    createdBy: 'Erika Musterfrau',
    retryFrom: new Date(Date.now() - HOUR).toISOString(),
    retryUntil: new Date(Date.now() + HOUR).toISOString(),
  },
  {
    id: '98000000-0000-4000-8000-000000000001',
    channel: 'email',
    state: 'sent',
    recipient: 'erika.musterfrau@lindenhof.example',
    subject: 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH',
    note: '',
    attempts: 1,
    failureCode: null,
    outcomeUnknown: false,
    createdAt: '2037-11-20T09:00:00.000Z',
    sentAt: '2037-11-20T09:00:05.000Z',
    createdBy: 'Erika Musterfrau',
    retryFrom: null,
    retryUntil: null,
  },
]);

/** The page's delivery read once it has answered. React reads such a promise without waiting, on the server too. */
export function answeredRead<T>(state: T): Promise<T> {
  return Object.assign(Promise.resolve(state), { status: 'fulfilled', value: state });
}

/** „Versand“ as the invoice page renders it: only an issued invoice can send. */
export function InvoiceDeliveriesContractFixture({
  cancelled,
  list = DELIVERIES,
}: {
  cancelled: boolean;
  list?: DeliveryList;
}): React.JSX.Element {
  const invoiceId = '96000000-0000-4000-8000-000000000001';
  const send = useInvoiceSend(invoiceId);
  const deliveries = useMemo(
    () => answeredRead({ list, sendMode: cancelled ? null : 'email' } as const),
    [list, cancelled],
  );
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <InvoiceDeliverySection
          invoiceId={invoiceId}
          invoiceNumber="RE-2037-001"
          deliveries={deliveries}
          send={send}
        />
      </main>
    </BannerProvider>
  );
}

/** One email whose first attempt went unanswered and whose retry failed; its retry window is still open. */
const UNCLEAR_FAILED: DeliveryEntry = {
  id: '98000000-0000-4000-8000-000000000005',
  channel: 'email',
  state: 'failed',
  recipient: 'verwaltung@lindenhof.example',
  subject: 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH',
  note: '',
  attempts: 2,
  failureCode: 'email_provider_503',
  outcomeUnknown: true,
  createdAt: '2037-11-21T10:00:00.000Z',
  sentAt: null,
  createdBy: 'Erika Musterfrau',
  retryFrom: new Date(Date.now() - HOUR).toISOString(),
  retryUntil: new Date(Date.now() + HOUR).toISOString(),
};

/**
 * „Versand“ of an issued invoice with that email; a refresh brings one more
 * attempt, which the provider refused. A `stale` page predates the unanswered
 * attempt, so its row shows only the first attempt's failure.
 */
export function InvoiceDeliveryRetryContractFixture({
  stale = false,
}: {
  stale?: boolean;
}): React.JSX.Element {
  const [entry, setEntry] = useState<DeliveryEntry>(
    stale ? { ...UNCLEAR_FAILED, attempts: 1, outcomeUnknown: false } : UNCLEAR_FAILED,
  );
  useEffect(() => {
    window.uiContractDeliveryRefresh = () =>
      setEntry((current) => ({
        ...current,
        attempts: current.attempts + 1,
        failureCode: 'email_provider_422',
      }));
  }, []);
  return <InvoiceDeliveriesContractFixture cancelled={false} list={deliveryList([entry])} />;
}

const MINUTE = 60 * 1000;

/**
 * Server-renders an issued invoice's „Versand“ five minutes before the browser
 * hydrates it, and hydrates it. Its one email went out a quarter hour ago and
 * has had no answer for the last minute: the server's clock and the browser's
 * see different rows when either reads its own.
 */
export function mountInvoiceDeliveriesHydration(root: HTMLElement): void {
  const hydratedAt = Date.now();
  const sending = deliveryList([
    {
      id: '98000000-0000-4000-8000-000000000004',
      channel: 'email',
      state: 'sending',
      recipient: 'erika.musterfrau@lindenhof.example',
      subject: 'Rechnung RE-2037-001 – Haustechnik Sonnenberg GmbH',
      note: '',
      attempts: 1,
      failureCode: null,
      outcomeUnknown: false,
      createdAt: new Date(hydratedAt - 11 * MINUTE).toISOString(),
      sentAt: null,
      createdBy: 'Erika Musterfrau',
      retryFrom: new Date(hydratedAt - MINUTE).toISOString(),
      retryUntil: new Date(hydratedAt + 23 * 60 * MINUTE).toISOString(),
    },
  ]);
  const page = <InvoiceDeliveriesContractFixture cancelled={false} list={sending} />;
  const clock = Date.now;
  Date.now = () => hydratedAt - 5 * MINUTE;
  try {
    root.innerHTML = renderToString(page);
  } finally {
    Date.now = clock;
  }
  window.uiContractHydrationErrors = [];
  hydrateRoot(root, page, {
    onRecoverableError: (error) => window.uiContractHydrationErrors.push(String(error)),
  });
}
