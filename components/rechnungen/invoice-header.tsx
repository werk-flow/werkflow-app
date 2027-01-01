'use client';

import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { FormPair } from '@/components/shared/form-pair';
import { useKeptRecordHold } from '@/components/shared/kept-record';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import { TextLink } from '@/components/ui/text-link';
import { useHydrated } from '@/hooks/use-hydrated';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { deleteInvoiceDraft } from '@/lib/invoices/actions';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { DraftFact } from './invoice-draft-frame';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const DELETE_FAILED = INVOICE_FAILURE_MESSAGES.delete_failed ?? '';

/** Customer, Rechnungsempfänger and the work the draft bills, over its fields. */
export function InvoiceFacts({ invoice }: { invoice: InvoiceDetail }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
      <FormPair>
        <DraftFact label="Kunde">
          <TextLink href={`/kunden/${invoice.client.id}`}>{invoice.client.name}</TextLink>
        </DraftFact>
        <DraftFact label="Rechnungsempfänger">
          <p>{invoice.recipient.name}</p>
          {invoice.recipient.address && <p className="text-muted-foreground">{invoice.recipient.address}</p>}
        </DraftFact>
      </FormPair>
      <DraftFact label="Abrechnen für">
        {invoice.work ? (
          <TextLink href={invoice.work.href}>{invoice.work.label}</TextLink>
        ) : (
          <span className="text-muted-foreground">Ohne Bezug</span>
        )}
      </DraftFact>
    </div>
  );
}

/** „Entwurf löschen“ in the page's menu: a draft has no number, so it leaves no gap; its history stays. */
export function InvoiceDraftMenu({ invoice }: { invoice: InvoiceDetail }) {
  const router = useRouter();
  // The version the office opened the confirmation on, null while it is closed: a refresh meanwhile never
  // deletes changes the office did not see; a changed draft refuses it.
  const [openedVersion, setOpenedVersion] = useState<number | null>(null);
  const [attemptKey] = useState(() => crypto.randomUUID());
  const { run: runDelete } = useServerAction(deleteInvoiceDraft);
  // The server's HTML shows the menu before its handlers are there.
  const hydrated = useHydrated();
  // The menu stands over the part a failed refresh locks: on old data it waits too, also one already open.
  const held = useKeptRecordHold();
  return (
    <>
      <RecordToolsMenu
        disabled={!hydrated || held !== null}
        menu={[
          {
            id: 'delete',
            label: 'Entwurf löschen',
            icon: Trash2,
            danger: true,
            disabled: held !== null,
            onClick: () => setOpenedVersion(invoice.version),
          },
        ]}
      />
      {openedVersion !== null && (
        <ConfirmActionDialog
          open
          onOpenChange={(open) => !open && setOpenedVersion(null)}
          title={`Entwurf für „${invoice.client.name}“ löschen?`}
          description="Der Entwurf und seine Positionen werden gelöscht. Das lässt sich nicht rückgängig machen."
          confirmLabel="Endgültig löschen"
          variant="destructive"
          confirmDisabled={held !== null}
          onConfirm={async () => {
            const result = await runDelete({
              invoiceId: invoice.id,
              expectedVersion: openedVersion,
              attemptKey,
            }).catch(() => null);
            if (!result?.success) {
              return result
                ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, DELETE_FAILED)
                : DELETE_FAILED;
            }
            router.push(`/rechnungen?deleted_invoice=${encodeURIComponent(invoice.client.name)}`);
            return null;
          }}
        >
          {held}
        </ConfirmActionDialog>
      )}
    </>
  );
}
