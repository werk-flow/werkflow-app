'use client';

import { Fragment, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { FormPair } from '@/components/shared/form-layout';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { ListRow } from '@/components/ui/list-row';
import type { InventoryImportRow } from '@/lib/inventory/action-inputs';
import {
  importRowEffect,
  importRowProblem,
  type ImportPriceChange,
  type ImportRowOutcome,
  type ImportTotals,
  type InventoryImportMode,
} from '@/lib/inventory/csv-import';
import { formatPriceChange } from '@/lib/inventory/article-terms-format';
import { formatInventoryQuantity, getInventoryUnitLabel } from '@/lib/inventory/types';
import { cn, formatGermanDate } from '@/lib/utils';
import { figureClass } from '@/components/ui/figure';

// A preview of a large file reveals its rows in steps, so the dialog stays responsive.
const ROWS_PER_STEP = 100;

const ROW_STATE_LABELS = {
  rejected: 'Abgelehnt',
  missing_location: 'Ohne Lager',
  new: 'Neu',
  existing: 'Vorhanden',
} as const;

function rowState(row: ImportRowOutcome): keyof typeof ROW_STATE_LABELS {
  if (row.outcome === 'rejected' || row.outcome === 'missing_location') return row.outcome;
  return row.matchedBy === null ? 'new' : 'existing';
}

const MATCHED_BY_LABELS = { internal_sku: 'über Artikelnummer', barcode: 'über Barcode' } as const;

/** Keep source order when the mappings stack on a phone. An odd last field stays in the first column. */
export function ImportFieldPairs({ children }: { children: ReactElement[] }) {
  return (
    <>
      {children.map((field, index) =>
        index % 2 === 0 ? (
          <FormPair key={field.key}>
            {field}
            {children[index + 1] ?? <></>}
          </FormPair>
        ) : null,
      )}
    </>
  );
}

/** One row of the file and what the import does with it. */
function OutcomeRow({
  row,
  fileRow,
  lineNumber,
  mode,
}: {
  row: ImportRowOutcome;
  fileRow: InventoryImportRow | undefined;
  lineNumber: number;
  mode: InventoryImportMode;
}) {
  const state = rowState(row);
  const problem = importRowProblem(row, fileRow?.unit ?? null);
  const effect = importRowEffect(row, mode);
  const name = row.itemName ?? (fileRow?.name.trim() || 'Ohne Artikelname');
  const matched = row.matchedBy === null ? '' : ` · vorhandener Artikel ${MATCHED_BY_LABELS[row.matchedBy]}`;
  return (
    <ListRow
      variant="plain"
      className="px-0 py-2"
      rowId={`import-row-${row.index}`}
      data-testid="inventory-import-row"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="wrap-anywhere text-sm font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">
            Zeile {lineNumber}
            {row.unit ? ` · Einheit ${getInventoryUnitLabel(row.unit)}` : ''}
            {matched}
          </p>
          {effect && <p className="text-sm">{effect}</p>}
          {row.unit &&
            row.priceChanges.map((change) => (
              <p key={change.kind} className="text-sm tabular-nums">
                {importPriceChangeText(change, row.unit ?? '')}
              </p>
            ))}
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </div>
        <StatusPill domain="importRow" state={state}>
          {ROW_STATE_LABELS[state]}
        </StatusPill>
      </div>
    </ListRow>
  );
}

/** „Einkaufspreis: 4,00 € je m → 4,50 € je m ab 17.11.2026“. */
function importPriceChangeText(change: ImportPriceChange, unit: string): string {
  return `${formatPriceChange(change.kind, change.old, change.new, unit)} ab ${formatGermanDate(change.validFrom)}`;
}

/** The counts of an import's preview or result, one figure per label. */
export function ImportCountGrid({ counts }: { counts: readonly { label: string; value: number }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {counts.map((count) => (
        <div key={count.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{count.label}</dt>
          <dd className={figureClass('tile')}>{count.value.toLocaleString('de-DE')}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows of an import revealed in steps, so a long list keeps the dialog responsive. */
export function RevealedImportRows<Row>({
  rows,
  rowKey,
  renderRow,
}: {
  rows: readonly Row[];
  rowKey: (row: Row) => string | number;
  renderRow: (row: Row) => ReactNode;
}) {
  const [visibleCount, setVisibleCount] = useState(ROWS_PER_STEP);
  return (
    <>
      <div className="divide-y">
        {rows.slice(0, visibleCount).map((row) => (
          <Fragment key={rowKey(row)}>{renderRow(row)}</Fragment>
        ))}
      </div>
      {rows.length > visibleCount && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setVisibleCount((count) => count + ROWS_PER_STEP)}
        >
          Weitere {Math.min(ROWS_PER_STEP, rows.length - visibleCount)} Zeilen anzeigen
        </Button>
      )}
    </>
  );
}

export function ImportPreviewSection({
  title,
  apart,
  description,
  children,
}: {
  title: string;
  apart: boolean;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn('grid grid-cols-1 gap-4 md:gap-4.5', apart && 'mt-3')}>
      <div className="space-y-1">
        <SectionTitle className="text-foreground">{title}</SectionTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Such rows under a heading of their own. */
export function ImportRowsSection<Row>({
  title,
  ...rows
}: { title: string } & ComponentProps<typeof RevealedImportRows<Row>>) {
  return (
    <section aria-label={title} className="space-y-1">
      <SectionTitle className="text-foreground">{title}</SectionTitle>
      <RevealedImportRows {...rows} />
    </section>
  );
}

/** Saves an import's report of rows with a note as `<name>-hinweise.csv`. */
export function downloadImportReport(baseName: string, csv: Uint8Array) {
  const url = URL.createObjectURL(new Blob([csv.slice()], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${baseName}-hinweise.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

// A long mapping may have been scrolled to its last column. Start the review at its totals.
function showImportTotals(element: HTMLElement | null) {
  element?.scrollIntoView({ block: 'start' });
}

/** The counts above the rows: new, matched, rejected, and the stock each Lager receives. */
export function ImportTotalsSummary({ totals, mode }: { totals: ImportTotals; mode: InventoryImportMode }) {
  return (
    <section ref={showImportTotals} aria-label="Summen" className="space-y-3">
      <ImportCountGrid
        counts={[
          { label: 'Neue Artikel', value: totals.created },
          { label: 'Vorhandene Artikel', value: totals.matched },
          { label: 'Geänderte Preise', value: totals.pricesChanged },
          { label: 'Abgelehnt', value: totals.rejected },
        ]}
      />
      <div className="space-y-1 text-sm tabular-nums">
        {mode === 'master_data' ? (
          <p>Nur Stammdaten und Preise: Es wird kein Bestand gebucht.</p>
        ) : totals.locations.length === 0 ? (
          <p className="text-muted-foreground">Es kommt kein Bestand dazu.</p>
        ) : (
          totals.locations.map((location) => (
            <p key={location.locationName}>
              <span className="font-medium">
                {location.locationName}
                {location.isNew ? ' (neues Lager)' : ''}:
              </span>{' '}
              {location.quantities
                .map((entry) => `+${formatInventoryQuantity(entry.quantity, entry.unit, 3)}`)
                .join(', ')}
            </p>
          ))
        )}
        {totals.withoutLocation > 0 && (
          <p className="text-warning-text">
            {totals.withoutLocation} {totals.withoutLocation === 1 ? 'Zeile' : 'Zeilen'} ohne Lager: Artikel
            übernommen, kein Bestand gebucht.
          </p>
        )}
      </div>
    </section>
  );
}

/** Every row's effect, all rows or only those with a note, revealed in steps. */
export function ImportOutcomeList({
  outcomes,
  importRows,
  lineNumbers,
  mode,
  onlyProblems = false,
}: {
  outcomes: readonly ImportRowOutcome[];
  importRows: readonly InventoryImportRow[];
  lineNumbers: readonly number[];
  mode: InventoryImportMode;
  onlyProblems?: boolean;
}) {
  const [filter, setFilter] = useState<'all' | 'problems'>(onlyProblems ? 'problems' : 'all');
  const problemRows = outcomes.filter((row) => importRowProblem(row, null) !== null);
  // The result shows only rows with a note; its list may keep the preview's filter state.
  const shown = onlyProblems || filter === 'problems' ? problemRows : outcomes;
  return (
    <section aria-label="Zeilen" className="space-y-3">
      {!onlyProblems && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="inventory-import-only-problems"
            checked={filter === 'problems'}
            onCheckedChange={(checked) => {
              setFilter(checked === true ? 'problems' : 'all');
            }}
          />
          <Label htmlFor="inventory-import-only-problems" className="text-action leading-normal">
            Nur Zeilen mit Hinweis zeigen ({problemRows.length} von {outcomes.length})
          </Label>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine Zeile mit Hinweis gefunden"
          reason="Jede Zeile kam ohne Hinweis durch."
          resetLabel="Alle Zeilen zeigen"
          onReset={() => setFilter('all')}
        />
      ) : (
        <RevealedImportRows
          // A changed filter starts the list from its first step again.
          key={filter}
          rows={shown}
          rowKey={(row) => row.index}
          renderRow={(row) => (
            <OutcomeRow
              row={row}
              fileRow={importRows[row.index]}
              lineNumber={lineNumbers[row.index] ?? row.index + 2}
              mode={mode}
            />
          )}
        />
      )}
    </section>
  );
}
