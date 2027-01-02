import { Download } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';

import { SettingsFact, SettingsFacts } from '@/components/settings/settings-facts';
import { SettingsNote } from '@/components/settings/settings-note';
import { Unseen } from '@/components/settings/settings-unseen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';

// Einstellungen → Abonnement & Abrechnung: what the page and its loading screen share. A module of its own,
// so the loading screen loads no server action.

export const SUBSCRIPTION_GROUP = { id: 'abo', title: 'Dein WerkFlow-Abo' } as const;
export const OUTLOOK_GROUP = { id: 'naechste-zahlung', title: 'Nächste Zahlung' } as const;
export const INVOICES_GROUP = {
  id: 'rechnungen',
  title: 'Rechnungen',
  description: 'Jede Rechnung ist eine E-Rechnung im ZUGFeRD-Format, als PDF zum Herunterladen.',
} as const;
export const CANCEL_SUBSCRIPTION = 'Abo kündigen';
/** What most organizations read, and so what the loading screen keeps room for. */
export const RENEWS_MONTHLY =
  'Dein Abo verlängert sich jeden Monat. Du kannst jederzeit kündigen, die Kündigung gilt zum Ende des bezahlten Monats.';

/** The subscription with its state. */
export function SubscriptionHeading({ pill, loading = false }: { pill: ReactElement; loading?: boolean }) {
  return (
    <>
      <span>{SUBSCRIPTION_GROUP.title}</span>
      <Unseen loading={loading}>{pill}</Unseen>
    </>
  );
}

/** The state in words, where a group's description stands: the loading screen does not know it yet. */
export function SubscriptionNote({ text, loading = false }: { text: string; loading?: boolean }) {
  return (
    <div className="-mt-2.5">
      <SettingsNote text={text} loading={loading} />
    </div>
  );
}

/** The way to a new Checkout, where a form of this page has its button. */
export function SubscribeStep({ label }: { label: string }) {
  return (
    <div className="flex flex-col justify-end md:flex-row">
      <Button asChild size="form-submit">
        <Link href="/upgrade">{label}</Link>
      </Button>
    </div>
  );
}

/** The next debit. A value that is missing is still loading; without an `amount` of its own there is no debit. */
export function OutlookFacts({
  dueAt,
  amount,
  paymentMethod,
}: {
  dueAt?: string;
  amount?: string | null;
  paymentMethod?: string;
}) {
  return (
    <SettingsFacts>
      <SettingsFact label="Fällig am">{dueAt}</SettingsFact>
      {amount !== null && <SettingsFact label="Betrag">{amount}</SettingsFact>}
      <SettingsFact label="Zahlungsart">{paymentMethod}</SettingsFact>
    </SettingsFacts>
  );
}

/** What cancelling means, in its confirmation. */
export function CancelTerms({ paidUntil }: { paidUntil: string }) {
  return (
    <>
      <p>
        Die Kündigung gilt zum Ende des bezahlten Monats. Dein Zugang läuft bis zum {paidUntil}, danach bucht
        WerkFlow nichts mehr ab.
      </p>
      <p className="mt-2">
        Bis dahin kannst du die Kündigung hier zurücknehmen. Bezahlte Zeit wird nicht anteilig erstattet.
      </p>
    </>
  );
}

export function BillingInvoiceRows({ children }: { children: ReactNode }) {
  return <ul className="divide-y">{children}</ul>;
}

export const INVOICE_PDF = (
  <>
    <Download aria-hidden="true" />
    PDF
  </>
);

/** One invoice: what it was for, its number and dates, then its amount and its PDF, on a phone below them. */
export function BillingInvoiceRow({
  purpose,
  storno = false,
  details,
  amount,
  pdf,
  error,
  loading = false,
}: {
  purpose: string;
  /** A Stornorechnung cancels an earlier invoice. */
  storno?: boolean;
  details: string;
  amount: string;
  pdf: ReactElement;
  error?: string | null;
  loading?: boolean;
}) {
  return (
    <li>
      <ListRow
        variant="result"
        skeleton={loading}
        className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between gap-x-4"
      >
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold wrap-anywhere">
            <Unseen loading={loading}>{purpose}</Unseen>
            {storno && <Badge variant="outline">Stornorechnung</Badge>}
          </div>
          <div className="flex text-sm text-muted-foreground wrap-anywhere">
            <Unseen loading={loading}>{details}</Unseen>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-4">
          <span className="flex text-sm tabular-nums">
            <Unseen loading={loading}>{amount}</Unseen>
          </span>
          {pdf}
        </div>
      </ListRow>
    </li>
  );
}
