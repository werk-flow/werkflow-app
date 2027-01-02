import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { describeFailure } from '@werkflow/copy/action-messages';
import { CustomerNumberDialog } from '@/components/settings/customer-number-dialog';
import { numberSaveFailure } from '@/components/settings/customer-numbers';
import { useBanner } from '@/components/ui/banner';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import { readMonthPartners } from '@/lib/accounting/month-actions';
import type { MonthRead } from '@/lib/accounting/month-read';
import { changedDetails } from '@/lib/settings/customer-number';
import { saveCustomerNumber } from '@/lib/settings/customer-number-actions';
import { MonthNumbers } from './month-numbers';

type Shown = Exclude<MonthRead, string>;
type Finding = Shown['findings'][number];
type Snapshot = Extract<Awaited<ReturnType<typeof readMonthPartners>>, { success: true }> & {
  organizationId: string;
  finding: Finding;
  documents: Map<string, string>;
};

export function useMonthPartner(preview: MonthRead | null) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [opening, setSelectedCause] = useState<Finding | null>(null);
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async (finding: Finding, clientIds: string[]) => {
    if (!preview || typeof preview === 'string') return;
    setSelectedCause(finding);
    const { organizationId } = preview;
    // The preview reports the latest affected invoice's address, with the last row winning ties.
    const invoiceId =
      finding.reason === 'partner_address_not_allowed'
        ? finding.documents.reduce((latest, doc) =>
            (latest.document_date ?? '') > (doc.document_date ?? '') ? latest : doc,
          ).invoice_id
        : null;
    const result = await readMonthPartners({
      organizationId,
      clientIds,
      ...(invoiceId && { invoiceId }),
    }).catch(() => null);
    if (!result?.success) {
      showBanner({
        variant: 'error',
        message: describeFailure(
          result?.error ?? 'load_failed',
          { account_numbers_used_up: 'Alle Debitorennummern sind vergeben. Sprich mit der Steuerberatung.' },
          'Die Angaben konnten nicht geladen werden. Bitte versuche es erneut.',
        ),
      });
      return;
    }
    const batch = finding.repair?.kind === 'numbers';
    const differentNumber =
      finding.repair?.kind === 'number' &&
      result.rows.some((row) =>
        finding.partners.some(
          (partner) =>
            partner.client_id === row.client_id && partner.account_number !== row.account?.account_number,
        ),
      );
    if (differentNumber || result.rows.some((row) => (batch ? !!row.account : !row.account))) {
      showBanner({
        variant: 'error',
        message:
          differentNumber && finding.documents.some((d) => d.is_reversal)
            ? 'Die aktuelle Debitorennummer weicht ab. Ist die Rechnung schon übergeben, gilt für das Storno die Nummer aus der früheren Übergabe. Sprich mit deiner Steuerberatung.'
            : 'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu.',
      });
      router.refresh();
      return;
    }
    const documents = new Map<string, string>();
    for (const row of result.rows) {
      if (result.rows.some((other) => other !== row && other.name === row.name)) {
        const labels = preview.documents.flatMap((d) =>
          d.partner.client_id === row.client_id && d.document_number ? [d.document_number] : [],
        );
        documents.set(row.client_id, labels.join(', '));
      }
    }
    setSnapshot({ ...result, organizationId, finding, documents });
  });
  function saved() {
    setSnapshot(null);
    router.refresh();
    showBanner({ variant: 'success', message: 'Die Angaben wurden gespeichert.' });
  }
  return {
    open: run,
    opening: isPending ? opening : null,
    dialog: snapshot && <MonthPartner data={snapshot} close={() => setSnapshot(null)} saved={saved} />,
  };
}

function MonthPartner({ data, close, saved }: { data: Snapshot; close: () => void; saved: () => void }) {
  const router = useRouter();
  const { rows, length, organizationId, finding } = data;
  const [customer] = rows;
  const { run, isPending } = useServerAction(saveCustomerNumber);
  const attempt = usePayloadAttemptKey();
  if (finding.repair?.kind === 'numbers')
    return (
      <MonthNumbers
        organizationId={organizationId}
        length={length}
        rows={rows}
        documents={data.documents}
        close={close}
        saved={saved}
        stale={() => router.refresh()}
      />
    );
  if (!customer?.account) return null;
  const { account, name } = customer;
  function repair() {
    if (finding.reason === 'partner_name_not_allowed') {
      const shorten = finding.length > finding.max_length;
      const limit = shorten
        ? ` DATEV nimmt höchstens ${finding.max_length} Zeichen, der Name hat ${finding.length}.`
        : '';
      return {
        kind: 'name' as const,
        title: shorten ? 'Name für DATEV kürzen' : 'Name für DATEV ändern',
        description: `Der Name „${name}“ bleibt in WerkFlow und auf der Rechnung unverändert.${limit}`,
        initial: { name: account.name ?? finding.value ?? '' },
      };
    }
    if (finding.reason === 'partner_address_not_allowed')
      return {
        kind: 'address' as const,
        title: 'Adresse für DATEV ändern',
        description: name,
        initial: data.address ?? {},
      };
    return undefined;
  }
  const focus = repair();
  return (
    <CustomerNumberDialog
      customer={customer}
      length={length}
      repair={focus}
      mappingFailed={false}
      close={close}
      pending={isPending}
      save={async (draft, refused) => {
        const payload = {
          organizationId,
          clientId: customer.client_id,
          version: account.version,
          number: draft.number.trim(),
          details: changedDetails(customer, draft, focus?.kind),
        };
        const result = await run({ ...payload, attemptKey: attempt.keyFor(JSON.stringify(payload)) }).catch(
          () => ({ success: false, error: 'update_failed' }) as const,
        );
        if (result.success) {
          saved();
          return;
        }
        if (result.error === 'stale_version') router.refresh();
        const { message, field } = numberSaveFailure(result);
        refused(message, focus?.kind === 'name' || (field === 'number' && focus) ? undefined : field);
      }}
    />
  );
}
