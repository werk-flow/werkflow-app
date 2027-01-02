'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ListPageRows } from '@/components/shared/list-page';
import { PreviewOpener, type RowPreview } from '@/components/shared/list-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { useRecordNavigation } from '@/components/shared/record-navigation';
import { FigureMarker } from '@/components/ui/figure-marker';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import {
  INVOICE_KIND_LABELS,
  billsWorkChain,
  invoiceDraftTitle,
  type InvoiceListEntry,
} from '@/lib/invoices/types';
import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatGermanDate } from '@/lib/utils';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { INVOICE_COLUMNS } from './invoices-columns';

export const invoicePath = (entry: InvoiceListEntry) => `/rechnungen/${entry.id}`;

/** A draft has no number until it is issued. */
export function numberLabel(entry: InvoiceListEntry): string {
  return entry.invoiceNumber ?? 'Ohne Nummer';
}

/** „Storno zu RE-2026-001“ or „Korrektur zu RE-2026-001“; null for an invoice that refers to none. */
export function refersToLabel(entry: InvoiceListEntry): string | null {
  if (!entry.refersTo) return null;
  const number = entry.refersTo.invoiceNumber ?? 'Ohne Nummer';
  return `${entry.refersTo.kind === 'storno' ? 'Storno' : 'Korrektur'} zu ${number}`;
}

/** „Anzahlungsrechnung“, „Abschlagsrechnung“ or „Schlussrechnung“; null for a plain Rechnung. */
export function kindLabel(entry: InvoiceListEntry): string | null {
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

/** An invoice without a number is a form, or a record of its own while it waits for its release. */
export function useInvoiceOpening() {
  const remember = useRecordNavigation();
  return ({ id, status, kind, submitted }: InvoiceListEntry) => {
    if (status === 'entwurf')
      remember?.(`/rechnungen/${id}`, invoiceDraftTitle(kind), submitted ? 'waiting' : 'form');
  };
}

/** Desktop table; a row shows its invoice beside the list, or opens it where no preview fits. */
export function InvoiceRows({
  entries,
  preview,
}: {
  entries: readonly InvoiceListEntry[];
  preview: RowPreview<InvoiceListEntry>;
}) {
  const router = useRouter();
  const onOpen = useInvoiceOpening();
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <InvoiceRow key={entry.id} entry={entry} onOpen={() => onOpen(entry)} />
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
                open={preview.current === entry}
                onClick={() => {
                  if (preview.preview?.(entry.id)) return;
                  onOpen(entry);
                  router.push(`/rechnungen/${entry.id}`);
                }}
                {...rowIntentPrefetch(() => router.prefetch(`/rechnungen/${entry.id}`))}
              >
                <TableCell identity className="wrap-anywhere tabular-nums">
                  {/* A real link inside the clickable row for keyboard users and middle-click. */}
                  <Link
                    href={invoicePath(entry)}
                    onNavigate={() => onOpen(entry)}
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
                  <ClientRecipientLine
                    clientName={
                      <PreviewOpener
                        entry={entry}
                        preview={preview}
                        label={`${entry.clientName}, ${numberLabel(entry)}`}
                        // On narrow screens, target the cell because hydration can replace this button mid-press.
                        className="block max-w-full truncate max-2xl:pointer-events-none"
                      >
                        {entry.clientName}
                      </PreviewOpener>
                    }
                    recipientName={entry.recipientName}
                  />
                </TableCell>
                <TableCell>
                  <InvoiceStatusBadge status={entry.status} submitted={entry.submitted} />
                </TableCell>
                <TableCell numeric>{formatScreenEuroCents(entry.grossCents)}</TableCell>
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
            {formatScreenEuroCents(entry.grossCents)}
          </span>
        </>
      }
    />
  );
}
