'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ListPageRows } from '@/components/shared/list-page';
import { ListResultRow } from '@/components/shared/list-rows';
import { FigureMarker } from '@/components/ui/marker';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { INVOICE_KIND_LABELS, billsWorkChain, type InvoiceListEntry } from '@/lib/invoices/types';
import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatGermanDate } from '@/lib/utils';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { INVOICE_COLUMNS } from './invoices-columns';
import { loadInvoiceDraft, useInvoiceDraftOpening } from './open-invoice-draft';
import { loadInvoiceRecord, loadInvoiceWaiting } from './open-invoice-record';

const invoicePath = (entry: InvoiceListEntry) => `/rechnungen/${entry.id}`;

const isFormDraft = (entry: InvoiceListEntry) => entry.status === 'entwurf' && !entry.submitted;

/** Loads the view a row opens beside the page's data, not after it. */
function loadView(entry: InvoiceListEntry) {
  if (isFormDraft(entry)) void loadInvoiceDraft();
  else if (entry.status === 'entwurf') void loadInvoiceWaiting();
  else void loadInvoiceRecord();
}

/** A draft has no number until it is issued. */
function numberLabel(entry: InvoiceListEntry): string {
  return entry.invoiceNumber ?? 'Ohne Nummer';
}

/** „Storno zu RE-2026-001“ or „Korrektur zu RE-2026-001“; null for an invoice that refers to none. */
function refersToLabel(entry: InvoiceListEntry): string | null {
  if (!entry.refersTo) return null;
  const number = entry.refersTo.invoiceNumber ?? 'Ohne Nummer';
  return `${entry.refersTo.kind === 'storno' ? 'Storno' : 'Korrektur'} zu ${number}`;
}

/** „Anzahlungsrechnung“, „Abschlagsrechnung“ or „Schlussrechnung“; null for a plain Rechnung. */
function kindLabel(entry: InvoiceListEntry): string | null {
  return billsWorkChain(entry.kind) ? INVOICE_KIND_LABELS[entry.kind] : null;
}

/** The admin's way to the invoices that wait for release. */
export function WaitingInvoicesLink({ count }: { count: number }) {
  return (
    <Link
      href="/rechnungen/freigabe"
      className="flex items-center gap-2 rounded-lg bg-panel px-4 py-3 text-action focus-surface"
    >
      <FigureMarker family="waiting" />
      <span className="min-w-0 flex-1">
        {count === 1 ? 'Eine Rechnung wartet' : `${count} Rechnungen warten`} auf deine Freigabe.
      </span>
      <span className="flex shrink-0 items-center gap-1 font-semibold text-primary-text hover:underline">
        Zur Freigabe
        <ChevronRight aria-hidden="true" className="size-3.5" />
      </span>
    </Link>
  );
}

/** Desktop table; a row opens the invoice and prefetches it on intent. */
export function InvoiceRows({ entries }: { entries: readonly InvoiceListEntry[] }) {
  const router = useRouter();
  const openDraft = useInvoiceDraftOpening();
  /** Only a draft opens as a form; one that waits for its release opens as a record, like an issued invoice. */
  const open = (entry: InvoiceListEntry) => {
    if (isFormDraft(entry)) openDraft(entry.id, entry.kind);
    else loadView(entry);
  };
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <InvoiceRow key={entry.id} entry={entry} onOpen={() => open(entry)} />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVOICE_COLUMNS} />
          <TableBody>
            {entries.map((entry) => (
              <TableRow
                key={entry.id}
                rowId={entry.id}
                interactive
                onClick={() => {
                  open(entry);
                  router.push(`/rechnungen/${entry.id}`);
                }}
                {...rowIntentPrefetch(() => router.prefetch(`/rechnungen/${entry.id}`))}
                onPointerEnter={() => loadView(entry)}
              >
                <TableCell className="wrap-anywhere tabular-nums">
                  {/* A real link inside the clickable row for keyboard users and middle-click. */}
                  <Link
                    href={invoicePath(entry)}
                    onNavigate={() => open(entry)}
                    aria-label={invoiceLinkLabel(entry)}
                    onClick={(event) => event.stopPropagation()}
                    className="rounded-sm font-semibold focus-control"
                  >
                    {numberLabel(entry)}
                  </Link>
                  {kindLabel(entry) && <p className="text-xs text-muted-foreground">{kindLabel(entry)}</p>}
                  {entry.refersTo && <p className="text-xs text-muted-foreground">{refersToLabel(entry)}</p>}
                </TableCell>
                <TableCell className="max-w-0" title={customerLabel(entry)}>
                  <ClientRecipientLine clientName={entry.clientName} recipientName={entry.recipientName} />
                </TableCell>
                <TableCell>
                  <InvoiceStatusBadge status={entry.status} submitted={entry.submitted} />
                </TableCell>
                <TableCell numeric>{formatEuroCents(entry.grossCents)}</TableCell>
                <TableCell className="tabular-nums">{formatGermanDate(entry.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function customerLabel(entry: InvoiceListEntry) {
  return entry.recipientName ? `${entry.clientName}, Rechnung an ${entry.recipientName}` : entry.clientName;
}

function invoiceLinkLabel(entry: InvoiceListEntry) {
  return `Rechnung öffnen: ${[customerLabel(entry), numberLabel(entry), kindLabel(entry), refersToLabel(entry)].filter(Boolean).join(', ')}`;
}

function InvoiceRow({ entry, onOpen }: { entry: InvoiceListEntry; onOpen: () => void }) {
  return (
    <ListResultRow
      title={entry.clientName}
      link={{
        href: invoicePath(entry),
        onNavigate: onOpen,
        title: customerLabel(entry),
        'aria-label': invoiceLinkLabel(entry),
      }}
      status={<InvoiceStatusBadge status={entry.status} submitted={entry.submitted} />}
      {...(entry.recipientName && { subtitle: `Rechnung an ${entry.recipientName}` })}
      meta={
        <>
          <span className="flex min-w-0 flex-1 flex-wrap gap-x-2 tabular-nums">
            {[
              numberLabel(entry),
              kindLabel(entry),
              refersToLabel(entry),
              `geändert ${formatGermanDate(entry.updatedAt)}`,
            ].map(
              (part) =>
                part && (
                  <span className="wrap-anywhere" key={part}>
                    {part}
                  </span>
                ),
            )}
          </span>
          <span className="self-start font-semibold whitespace-nowrap text-foreground tabular-nums">
            {formatEuroCents(entry.grossCents)}
          </span>
        </>
      }
    />
  );
}
