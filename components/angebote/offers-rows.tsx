'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { ListPageRows } from '@/components/shared/list-page';
import type { useRowPreview } from '@/components/shared/list-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { PlainButton } from '@/components/ui/plain-button';
import { ListTableFrame } from '@/components/ui/skeleton-table';
import { TableCell, TableRow } from '@/components/ui/table';
import type { OfferListEntry } from '@/lib/offers/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatGermanDate } from '@/lib/utils';
import { OfferStatusBadge } from './offers-list';
import { OFFER_COLUMNS } from './offers-columns';

export const offerPath = (entry: OfferListEntry) => `/angebote/${entry.id}`;

type Preview = Pick<
  ReturnType<typeof useRowPreview<OfferListEntry>>,
  // The open row's number takes the focus back when the preview closes.
  'current' | 'opener' | 'preview'
>;

function OfferTableRow({ entry, current, opener, preview }: Preview & { entry: OfferListEntry }) {
  const router = useRouter();
  const href = offerPath(entry);
  const open = current === entry;
  return (
    <TableRow
      rowId={entry.id}
      interactive
      open={open}
      className="text-action"
      onClick={() => {
        if (!preview?.(entry.id)) router.push(href);
      }}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity className="max-w-0">
        {/* A real link inside the clickable row for keyboard users and middle-click. */}
        <Link
          href={href}
          title={entry.title}
          onClick={(event) => event.stopPropagation()}
          className="block truncate rounded-sm text-sm font-semibold focus-control hover:underline"
        >
          {entry.title}
        </Link>
        {preview ? (
          <PlainButton
            ref={open ? opener : null}
            aria-label={`Vorschau: ${entry.offerNumber} ${entry.title}`}
            aria-pressed={open}
            // On narrow screens, target the cell because hydration can replace this button mid-press.
            className="text-xs text-muted-foreground tabular-nums max-2xl:pointer-events-none"
          >
            {entry.offerNumber}
          </PlainButton>
        ) : (
          <p className="text-xs text-muted-foreground tabular-nums">{entry.offerNumber}</p>
        )}
      </TableCell>
      <TableCell className="max-w-0">
        <ClientRecipientLine clientName={entry.clientName} recipientName={entry.recipientName} />
      </TableCell>
      <TableCell>
        <OfferStatusBadge status={entry.status} validUntil={entry.validUntil} />
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">{formatGermanDate(entry.validUntil)}</TableCell>
    </TableRow>
  );
}

function OfferPhoneRow({ entry }: { entry: OfferListEntry }) {
  return (
    <ListResultRow
      title={entry.title}
      status={<OfferStatusBadge status={entry.status} validUntil={entry.validUntil} />}
      link={{
        href: offerPath(entry),
        'aria-label': `Angebot öffnen: ${entry.offerNumber} ${entry.title}`,
      }}
      meta={
        <div className="min-w-0 space-y-0.5 wrap-anywhere">
          <p>{entry.clientName}</p>
          {entry.recipientName && <p>Rechnung an {entry.recipientName}</p>}
          <p className="tabular-nums">
            {entry.offerNumber} · gültig bis {formatGermanDate(entry.validUntil)}
          </p>
        </div>
      }
    />
  );
}

/** The page's offers: flat rows on a phone, a table from the tablet width on. */
export function OfferRows({
  entries,
  current,
  opener,
  preview,
}: Preview & { entries: readonly OfferListEntry[] }) {
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <OfferPhoneRow key={entry.id} entry={entry} />
        ))}
      </ListPageRows>
      <ListTableFrame columns={OFFER_COLUMNS}>
        {entries.map((entry) => (
          <OfferTableRow key={entry.id} entry={entry} current={current} opener={opener} preview={preview} />
        ))}
      </ListTableFrame>
    </>
  );
}
