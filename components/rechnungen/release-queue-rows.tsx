'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ListPageRows } from '@/components/shared/list-page';
import { ListResultRow } from '@/components/shared/list-rows';
import { useRecordNavigation } from '@/components/shared/record-navigation';
import { AlertDialogBody } from '@/components/ui/alert-dialog';
import { Marker } from '@/components/ui/marker';
import { SectionError } from '@/components/ui/section-error';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { formatScreenEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import type { ReleaseQueueEntry } from '@/lib/invoices/batch-release';
import { INVOICE_KIND_LABELS, invoiceDraftTitle, MAX_DEDUCTED_INSTALMENTS } from '@/lib/invoices/types';
import type { UnusualReason } from '@/lib/invoices/unusual';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatBerlinDateTime } from '@/lib/utils';
import { RELEASE_COLUMNS } from './release-queue-frame';

/** Why an invoice stands out, as the list says it. */
const UNUSUAL_REASON_LABELS: Record<UnusualReason, string> = {
  negative_total: 'Der Gesamtbetrag ist negativ.',
  credit_line: 'Sie enthält eine Gutschrift (negative Menge).',
  undeducted_instalments:
    'Die Schlussrechnung zieht Anzahlungen oder Abschläge des Vorhabens nicht ab, die an einen anderen Kunden oder Rechnungsempfänger gingen.',
  too_many_instalments: `Die Schlussrechnung hat mehr als ${MAX_DEDUCTED_INSTALMENTS} Anzahlungen und Abschläge. Öffne sie, um die Abzüge zu prüfen.`,
  correction: 'Sie korrigiert eine stornierte Rechnung.',
  other_recipient: 'Der Rechnungsempfänger ist nicht der Kunde.',
};

/** What the last press left to do: drafts it did not issue, with why, and issued ones whose original is not filed. */
export type PressNotices = {
  failed: Array<{ id: string; clientName: string; reason: string }>;
  unfiled: Array<{ id: string; clientName: string }>;
};

const linkLabel = (entry: ReleaseQueueEntry) =>
  `Rechnung öffnen: ${entry.clientName}, ${INVOICE_KIND_LABELS[entry.kind]}`;

function formatSkonto(skonto: NonNullable<ReleaseQueueEntry['skonto']>): string {
  return `${formatTaxRate(skonto.basisPoints)} · ${formatScreenEuroCents(skonto.netCents)} netto`;
}

/** Each reason on a line of its own. A sentence wraps under its words. */
function Reasons({ reasons }: Pick<ReleaseQueueEntry, 'reasons'>) {
  // Hidden while empty: an ordinary invoice has no reason.
  if (reasons.length === 0) return null;
  return (
    <ul className="mt-1 space-y-1 text-warning-text">
      {reasons.map((reason) => (
        <li key={reason}>
          <Marker name="review" wrap>
            {UNUSUAL_REASON_LABELS[reason]}
          </Marker>
        </li>
      ))}
    </ul>
  );
}

/** Each draft opens its page: customer, work, kind, who submitted it when, amount and any reasons. */
export function ReleaseRows({ entries }: { entries: readonly ReleaseQueueEntry[] }) {
  const router = useRouter();
  const remember = useRecordNavigation();
  const onOpen = ({ id, kind }: ReleaseQueueEntry) =>
    remember?.(`/rechnungen/${id}`, invoiceDraftTitle(kind), 'waiting');
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <ReleaseQueuePhoneRow key={entry.id} entry={entry} onOpen={() => onOpen(entry)} />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={RELEASE_COLUMNS} />
          <TableBody>
            {entries.map((entry) => (
              <TableRow
                key={entry.id}
                rowId={entry.id}
                interactive
                onClick={() => {
                  onOpen(entry);
                  router.push(`/rechnungen/${entry.id}`);
                }}
                {...rowIntentPrefetch(() => router.prefetch(`/rechnungen/${entry.id}`))}
              >
                <TableCell className="max-w-0">
                  {/* A real link inside the clickable row for keyboard users and middle-click. */}
                  <Link
                    href={`/rechnungen/${entry.id}`}
                    onNavigate={() => onOpen(entry)}
                    aria-label={linkLabel(entry)}
                    title={entry.clientName}
                    onClick={(event) => event.stopPropagation()}
                    className="block truncate rounded-sm font-semibold focus-control"
                  >
                    {entry.clientName}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {secondaryLines(entry).map((line) => (
                      <p key={line} className="truncate" title={line}>
                        {line}
                      </p>
                    ))}
                    {entry.skonto && <p>Skonto für Anzahlung: {formatSkonto(entry.skonto)}</p>}
                  </div>
                  <Reasons reasons={entry.reasons} />
                </TableCell>
                <TableCell>{INVOICE_KIND_LABELS[entry.kind]}</TableCell>
                <TableCell className="max-w-0 tabular-nums">
                  {formatBerlinDateTime(entry.submittedAt)}
                  {entry.submittedByName && (
                    <p className="truncate text-xs text-muted-foreground" title={entry.submittedByName}>
                      von {entry.submittedByName}
                    </p>
                  )}
                </TableCell>
                <TableCell numeric>
                  {entry.grossCents === null ? null : formatScreenEuroCents(entry.grossCents)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/** Below the customer: who receives the bill if it is someone else, then the work it bills. */
function secondaryLines(entry: ReleaseQueueEntry): string[] {
  return [entry.recipientName && `Rechnung an ${entry.recipientName}`, entry.workLabel].filter(
    (line): line is string => Boolean(line),
  );
}

function ReleaseQueuePhoneRow({ entry, onOpen }: { entry: ReleaseQueueEntry; onOpen: () => void }) {
  const [subtitle, ...further] = secondaryLines(entry);
  return (
    <ListResultRow
      title={entry.clientName}
      link={{
        href: `/rechnungen/${entry.id}`,
        onNavigate: onOpen,
        title: entry.clientName,
        'aria-label': linkLabel(entry),
      }}
      {...(entry.grossCents !== null && {
        status: (
          <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
            {formatScreenEuroCents(entry.grossCents)}
          </span>
        ),
      })}
      {...(subtitle && { subtitle })}
      meta={
        <div className="w-full min-w-0 space-y-0.5">
          {further.map((line) => (
            <p key={line} className="truncate">
              {line}
            </p>
          ))}
          <p className="flex flex-wrap gap-x-1">
            <span className="max-w-full truncate">
              {INVOICE_KIND_LABELS[entry.kind]} · vorgelegt
              {entry.submittedByName ? ` von ${entry.submittedByName}` : ''}
            </span>{' '}
            <span>am {formatBerlinDateTime(entry.submittedAt)}</span>
          </p>
          {entry.skonto && <p>Skonto für Anzahlung: {formatSkonto(entry.skonto)}</p>}
          <Reasons reasons={entry.reasons} />
        </div>
      }
    />
  );
}

/** What the confirmation says before a press, with how many wait for the next one. */
export function BatchReleaseDescription({ remaining }: { remaining: number }) {
  return (
    <>
      <p>
        Jede Rechnung erhält ihre eigene Rechnungsnummer und das heutige Rechnungsdatum, in der Reihenfolge,
        in der sie vorgelegt wurden. Danach lässt sich keine mehr ändern oder löschen.
      </p>
      {remaining > 0 && <p className="mt-2">Die übrigen {remaining} gibst du danach frei.</p>}
    </>
  );
}

export function BatchSkontoConfirmation({ entries }: { entries: readonly ReleaseQueueEntry[] }) {
  const discounts = entries.flatMap(({ id, clientName, skonto }) =>
    skonto === null ? [] : [{ id, clientName, skonto }],
  );
  // Hidden while empty: none of the chosen invoices takes off a Skonto.
  if (discounts.length === 0) return null;
  return (
    <AlertDialogBody>
      <p>Mit der Freigabe bestätigst du auch das Skonto für Anzahlung.</p>
      <ul className="list-disc space-y-1 pl-5">
        {discounts.map(({ id, clientName, skonto }) => (
          <li key={id}>
            {clientName}: {formatSkonto(skonto)}
          </li>
        ))}
      </ul>
    </AlertDialogBody>
  );
}

/** The drafts the last press did not issue, with why, and the issued ones still without their original. */
export function PressNoticeList({
  notices,
  entries,
}: {
  notices: PressNotices;
  entries: readonly Pick<ReleaseQueueEntry, 'id' | 'kind'>[];
}) {
  const remember = useRecordNavigation();
  function openFailure(id: string) {
    // A previous press can outlive its entry in the refreshed queue.
    const entry = entries.find((item) => item.id === id);
    if (entry) remember?.(`/rechnungen/${id}`, invoiceDraftTitle(entry.kind), 'waiting');
  }
  return (
    <div className="mb-7.5 space-y-4">
      {notices.failed.length > 0 && (
        <SectionError title="Für diese Rechnungen ist keine Freigabe bestätigt:">
          <ul className="list-disc space-y-1 pl-5">
            {notices.failed.map((failure) => (
              <li key={failure.id}>
                <TextLink href={`/rechnungen/${failure.id}`} onNavigate={() => openFailure(failure.id)}>
                  {failure.clientName}
                </TextLink>
                : {failure.reason}
              </li>
            ))}
          </ul>
        </SectionError>
      )}
      {notices.unfiled.length > 0 && (
        <div className="space-y-2 rounded-lg bg-warning-soft p-4 text-sm text-warning-soft-foreground">
          <p>
            <span className="font-medium">Beleg ausstehend.</span> Diese Rechnungen sind ausgestellt, ihr
            Original ist aber noch nicht abgelegt. Öffne sie und wähle „Beleg erstellen“; Nummer und Inhalt
            bleiben gleich.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {notices.unfiled.map((entry) => (
              <li key={entry.id}>
                <TextLink href={`/rechnungen/${entry.id}`}>{entry.clientName}</TextLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
