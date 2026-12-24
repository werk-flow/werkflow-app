'use client';

import type { ReactElement, ReactNode } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import type { InventoryMovementHistoryEntry } from '@/lib/inventory/types';
import { INVENTORY_HISTORY_KIND_LABELS, formatInventoryQuantity } from '@/lib/inventory/types';
import { cn, formatBerlinDateTime, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { INVENTORY_MOVEMENT_COLUMNS } from './inventory-movement-columns';
import { WholeNumbers } from './inventory-parts';
import { formatMovementTarget, movesStock, type MovementEnd } from './inventory-row-format';
import { ITEM_COLUMN_CLASS } from './inventory-table-columns';

/**
 * The movement history of `/inventar`: every stock movement and every use of
 * job material on the open page, newest first.
 */
export function InventoryMovementsView({
  entries,
  hasAny,
  onReset,
}: {
  entries: InventoryMovementHistoryEntry[];
  /** Whether the organization has booked anything at all. */
  hasAny: boolean;
  onReset: () => void;
}): ReactElement {
  if (entries.length === 0) return <MovementsEmptyState hasAny={hasAny} onReset={onReset} />;
  return (
    <>
      <ListPageRows composed>
        <ul className="divide-y" aria-label="Bewegungen">
          {entries.map((entry) => (
            <li key={entry.id}>
              <MovementPhoneRow entry={entry} />
            </li>
          ))}
        </ul>
      </ListPageRows>
      <div className="hidden md:block">
        <Table list scrollLabel="Bewegungen">
          <ColumnsTableHeader columns={INVENTORY_MOVEMENT_COLUMNS} />
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <MovementCells entry={entry} />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

/** One bound of the history's date range (`YYYY-MM-DD`, empty for no bound). */
export function MovementDate({
  value,
  onChange,
  ...picker
}: {
  id: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <DatePicker
      {...picker}
      value={value ? parseIsoLocalDate(value) : undefined}
      onChange={(date) => onChange(date ? toLocalDateString(date) : '')}
    />
  );
}

function MovementsEmptyState({ hasAny, onReset }: { hasAny: boolean; onReset: () => void }): ReactElement {
  return hasAny ? (
    <EmptyState
      title="Keine Bewegungen gefunden"
      reason="Zu Suche und Filtern passt keine Bewegung."
      onReset={onReset}
    />
  ) : (
    <EmptyState
      title="Noch keine Bewegungen"
      reason="Es wurde noch kein Material gebucht."
      nextStep="Zugänge, Entnahmen, Verbrauch und Rückgaben erscheinen hier mit der ersten Buchung."
    />
  );
}

function MovementEndLabel({ end }: { end: MovementEnd }): ReactElement {
  const label = <WholeNumbers text={end.label} />;
  return end.href ? <TextLink href={end.href}>{label}</TextLink> : label;
}

/** A stock movement's signed change, or a use's quantity, which moves no stock and has no plus. */
function movementQuantity(entry: InventoryMovementHistoryEntry): string {
  const sign = movesStock(entry) && entry.quantity > 0 ? '+' : '';
  return `${sign}${formatInventoryQuantity(entry.quantity, entry.unit, 3)}`;
}

const formatStockQuantity = (quantity: number | null): string =>
  quantity === null ? '—' : quantity.toLocaleString('de-DE');

/** The stock around a movement; only a long amount takes a line of its own. A use's „Nach“ already says that the stock stays the same. */
function stockChange(entry: InventoryMovementHistoryEntry): ReactElement | null {
  if (!movesStock(entry)) return null;
  return (
    <span className="tabular-nums">
      <span className="inline-block">Vorher {formatStockQuantity(entry.quantityBefore)}</span> ·{' '}
      <span className="inline-block">Danach {formatStockQuantity(entry.quantityAfter)}</span>
    </span>
  );
}

/** One line of its own among the muted facts below a phone row's title. */
function FactLine({ children }: { children: ReactNode }): ReactElement {
  return <span className="min-w-0 basis-full wrap-anywhere">{children}</span>;
}

function MovementPhoneRow({ entry }: { entry: InventoryMovementHistoryEntry }): ReactElement {
  const { from, to } = formatMovementTarget(entry);
  const change = stockChange(entry);
  return (
    <ListResultRow
      title={entry.itemName}
      status={<span className="text-sm font-semibold tabular-nums">{movementQuantity(entry)}</span>}
      meta={
        <>
          <FactLine>
            {INVENTORY_HISTORY_KIND_LABELS[entry.kind]} · {formatBerlinDateTime(entry.createdAt)}
          </FactLine>
          <FactLine>
            <MovementEndLabel end={from} /> → <MovementEndLabel end={to} />
          </FactLine>
          {change && <FactLine>{change}</FactLine>}
          {entry.actorName && <FactLine>Von {entry.actorName}</FactLine>}
          {entry.reason && <FactLine>Grund: {entry.reason}</FactLine>}
        </>
      }
    />
  );
}

/**
 * A text cell of the history table: words wrap between each other, and only a
 * token longer than the cell's bound (a long article number or address)
 * breaks inside itself, so no column grows past its share.
 */
function BoundedText({ width, children }: { width: 'wide' | 'narrow'; children: ReactNode }): ReactElement {
  return (
    <span className={cn('block break-words', width === 'wide' ? 'max-w-56' : 'max-w-40')}>{children}</span>
  );
}

/** A fact that has a column of its own only on a wide screen. */
function FoldedFact({ className, children }: { className?: string; children: ReactNode }): ReactElement {
  return (
    <p
      className={cn(
        'text-xs text-muted-foreground wrap-anywhere',
        ITEM_COLUMN_CLASS.withoutOwnColumn,
        className,
      )}
    >
      {children}
    </p>
  );
}

/** The desktop cells of a movement, in column order. */
function MovementCells({ entry }: { entry: InventoryMovementHistoryEntry }): ReactElement {
  const { from, to } = formatMovementTarget(entry);
  const change = stockChange(entry);
  return (
    <>
      <TableCell className="text-muted-foreground">{formatBerlinDateTime(entry.createdAt)}</TableCell>
      <TableCell identity>
        <p className="font-semibold wrap-anywhere leading-tight">{entry.itemName}</p>
        {entry.reason && <FoldedFact>Grund: {entry.reason}</FoldedFact>}
      </TableCell>
      {[from, to].map((end, index) => (
        <TableCell key={index} className="min-w-32 wrap-anywhere" style={{ hyphens: 'auto' }}>
          <MovementEndLabel end={end} />
        </TableCell>
      ))}
      <TableCell>
        <BoundedText width="narrow">{INVENTORY_HISTORY_KIND_LABELS[entry.kind]}</BoundedText>
      </TableCell>
      <TableCell numeric className={ITEM_COLUMN_CLASS.wideOnly}>
        {formatStockQuantity(entry.quantityBefore)}
      </TableCell>
      <TableCell numeric className="whitespace-normal">
        <span className="font-medium whitespace-nowrap">{movementQuantity(entry)}</span>
        {change && <FoldedFact className="ml-auto w-36">{change}</FoldedFact>}
      </TableCell>
      <TableCell numeric className={ITEM_COLUMN_CLASS.wideOnly}>
        {formatStockQuantity(entry.quantityAfter)}
      </TableCell>
      <TableCell>
        <BoundedText width="narrow">{entry.actorName ?? '—'}</BoundedText>
      </TableCell>
      <TableCell className={ITEM_COLUMN_CLASS.wideOnly}>
        <BoundedText width="wide">{entry.reason ?? '—'}</BoundedText>
      </TableCell>
    </>
  );
}
