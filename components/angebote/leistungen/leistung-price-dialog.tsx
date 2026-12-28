'use client';

import { useState } from 'react';

import type { RetryStale } from '@/components/dokumente/stale-record-guard';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Section } from '@/components/shared/section';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ActionResult } from '@/lib/action-result';
import type { LeistungListEntry } from '@/lib/price-catalog/types';
import { formatGermanDate } from '@/lib/utils';
import { emptyLeistungPrice, leistungPriceErrors, type LeistungPriceForm } from './leistung-form-state';
import { LeistungPriceFields } from './leistung-price-fields';
import { pricePerUnit, unitShortLabel, VersionPill } from './leistung-prices';
import { useLeistungSave } from './use-leistung-save';

const HISTORY = 'Preisverlauf';

/**
 * The price history of one Leistung and the form for its next price. A
 * recorded price never changes; a second price for the same first day
 * replaces the first one for new offers and keeps it here as „Ersetzt“.
 */
export function LeistungPriceDialog({
  entry,
  priceDate,
  retryStale,
  onClose,
  onAddPrice,
}: {
  entry: LeistungListEntry;
  /** The Berlin day the list's prices were read for. */
  priceDate: string;
  retryStale: RetryStale;
  onClose: () => void;
  onAddPrice: (leistungId: string, price: LeistungPriceForm) => Promise<ActionResult>;
}) {
  const latest = entry.versions.find((version) => !version.superseded);
  const [price, setPrice] = useState(() => emptyLeistungPrice(latest));
  const errors = leistungPriceErrors(price, 'leistung-price');

  // The list's banner confirms the price; a failure keeps the dialog with its values.
  const { onSubmit, pending, error, feedback, shownErrors } = useLeistungSave(
    errors,
    () => onAddPrice(entry.id, price),
    onClose,
    retryStale,
  );

  const history = <LeistungPriceHistory entry={entry} priceDate={priceDate} />;
  const close = { label: 'Schließen', onClick: onClose };

  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="form"
      title={`Preise von „${entry.name}“`}
      description="Ein neuer Preis gilt ab seinem Tag. Frühere Preise bleiben, wie sie waren, und gesendete Angebote behalten ihren Preis."
      showDescriptionOnPhone
      state={
        entry.archived
          ? {
              kind: 'ready',
              content: (
                <div className="grid gap-4">
                  {feedback}
                  <Section title={HISTORY} density="form" state={{ kind: 'ready', content: history }} />
                  <p className="text-sm text-muted-foreground">
                    Die Leistung ist archiviert. Stelle sie wieder her, um einen neuen Preis zu erfassen.
                  </p>
                </div>
              ),
              secondaryActions: [close],
            }
          : {
              kind: 'form',
              cancel: false,
              secondaryAction: { ...close, variant: 'ghost' },
              form: {
                kind: 'ready',
                onSubmit,
                submit: { label: 'Preis speichern', pending },
                error,
                feedback,
                sections: [
                  { title: HISTORY, fields: history },
                  {
                    title: 'Neuer Preis',
                    fields: (
                      <LeistungPriceFields
                        prefix="leistung-price"
                        unitLabel={unitShortLabel(entry)}
                        form={price}
                        onChange={setPrice}
                        errors={shownErrors}
                      />
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}

/** Every version, latest first day first; a table on wide screens, rows on phones. */
function LeistungPriceHistory({ entry, priceDate }: { entry: LeistungListEntry; priceDate: string }) {
  const unitLabel = unitShortLabel(entry);
  return (
    <div>
      <ul className="divide-y md:hidden">
        {entry.versions.map((version) => (
          <li key={version.id} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium tabular-nums">ab {formatGermanDate(version.validFrom)}</p>
              <p className="text-sm tabular-nums">{pricePerUnit(version.salePriceCents, unitLabel)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Kostensatz{' '}
                {version.costRateCents === null ? '—' : pricePerUnit(version.costRateCents, unitLabel)} ·
                erfasst am {formatGermanDate(version.recordedAt)}
              </p>
            </div>
            <VersionPill entry={entry} version={version} priceDate={priceDate} />
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Gültig ab</TableHead>
              <TableHead numeric>Verkaufspreis</TableHead>
              <TableHead numeric>Kostensatz</TableHead>
              <TableHead>Erfasst am</TableHead>
              <TableHead>Stand</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entry.versions.map((version) => (
              <TableRow key={version.id}>
                <TableCell className="tabular-nums">{formatGermanDate(version.validFrom)}</TableCell>
                <TableCell numeric>{pricePerUnit(version.salePriceCents, unitLabel)}</TableCell>
                <TableCell numeric>
                  {version.costRateCents === null ? '—' : pricePerUnit(version.costRateCents, unitLabel)}
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {formatGermanDate(version.recordedAt)}
                </TableCell>
                <TableCell>
                  <VersionPill entry={entry} version={version} priceDate={priceDate} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
