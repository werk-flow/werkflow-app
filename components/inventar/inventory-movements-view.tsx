'use client';

import type { ReactElement } from 'react';

import { InventoryPhoneList, InventoryRowDetails } from './inventory-parts';
import { ListResultRow } from '@/components/shared/list-rows';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import type { InventoryMovementHistoryEntry, InventoryMovementPage } from '@/lib/inventory/types';
import { INVENTORY_HISTORY_KIND_LABELS, formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import {
  MovementTable,
  MovementTextCell,
  MovementWorkLabel,
  StockChange,
} from './inventory-movement-columns';
import { ListPagination } from '@/components/shared/list-pagination';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { formatMovementTarget, movesStock, type MovementEnd } from './inventory-row-format';

/** The office's history, with its own retry. A vanished page keeps just the way back. */
export function InventoryMovementsView({
  history,
  page,
  busy,
  onPageChange,
  onReset,
}: {
  history: InventoryMovementPage;
  page: number;
  busy: boolean;
  onPageChange: (page: number) => void;
  onReset: () => void;
}) {
  if (history.status === 'failed')
    return <RegionLoadError title="Die Bewegungen konnten nicht geladen werden" />;
  return (
    <div aria-busy={busy} inert={busy}>
      {history.entries.length ? (
        <MovementRows entries={history.entries} />
      ) : (
        history.total === 0 && page === 1 && <MovementsEmptyState hasAny={history.hasAny} onReset={onReset} />
      )}
      <ListPagination
        label="Bewegungsseiten"
        page={page}
        total={history.total}
        busy={busy}
        onPageChange={onPageChange}
      />
    </div>
  );
}
function MovementRows({ entries }: { entries: InventoryMovementHistoryEntry[] }) {
  return (
    <>
      <InventoryPhoneList label="Bewegungen">
        {entries.map((entry) => (
          <li key={entry.id}>
            <MovementPhoneRow entry={entry} />
          </li>
        ))}
      </InventoryPhoneList>
      <MovementTable>
        {entries.map((entry) => (
          <TableRow key={entry.id}>
            <MovementCells entry={entry} />
          </TableRow>
        ))}
      </MovementTable>
    </>
  );
}

/** One bound of the history's date range (`YYYY-MM-DD`, empty for no bound). */
export function MovementDate({
  value,
  onChange,
  id,
  ariaLabel,
}: {
  id: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <DatePicker
      id={id}
      ariaLabel={ariaLabel}
      value={value ? parseIsoLocalDate(value) : undefined}
      onChange={(date) => onChange(date ? toLocalDateString(date) : '')}
    />
  );
}

function MovementsEmptyState({ hasAny, onReset }: { hasAny: boolean; onReset: () => void }) {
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

function MovementEndLabel({ end, phone = false }: { end: MovementEnd; phone?: boolean }) {
  if (end.href)
    return (
      <TextLink href={end.href}>
        <MovementWorkLabel label={end.label} dot={phone && !!end.projectLabel} />
        {end.projectLabel && (
          <>
            {phone ? ' ' : <br />}
            <MovementWorkLabel label={end.projectLabel} />
          </>
        )}
      </TextLink>
    );
  const slash = end.label.indexOf('/');
  if (slash < 0) return end.label;
  return (
    <>
      {end.label.slice(0, slash + 1)}
      <wbr />
      {end.label.slice(slash + 1)}
    </>
  );
}

/** A stock movement's signed change, or a use's quantity, which moves no stock and has no plus. */
function movementQuantity(entry: InventoryMovementHistoryEntry): string {
  const sign = movesStock(entry) && entry.quantity > 0 ? '+' : '';
  return `${sign}${formatInventoryQuantity(entry.quantity, entry.unit, 3).replace(/^-/, '−')}`;
}

const formatStockQuantity = (quantity: number | null): string =>
  quantity === null ? '—' : quantity.toLocaleString('de-DE');

function MovementPhoneRow({ entry }: { entry: InventoryMovementHistoryEntry }): ReactElement {
  const { from, to } = formatMovementTarget(entry);
  return (
    <ListResultRow
      title={entry.itemName}
      status={<span className="text-sm font-semibold tabular-nums">{movementQuantity(entry)}</span>}
      meta={
        <InventoryRowDetails>
          <p>
            {INVENTORY_HISTORY_KIND_LABELS[entry.kind]} · {formatBerlinDateTime(entry.createdAt)}
          </p>
          <p>
            <MovementEndLabel end={from} phone /> → <MovementEndLabel end={to} phone />
          </p>
          {movesStock(entry) && (
            <p>
              <StockChange
                before={formatStockQuantity(entry.quantityBefore)}
                after={formatStockQuantity(entry.quantityAfter)}
              />
            </p>
          )}
          {entry.actorName && <p>Von {entry.actorName}</p>}
          {entry.reason && <p>Grund: {entry.reason}</p>}
        </InventoryRowDetails>
      }
    />
  );
}

function MovementCells({ entry }: { entry: InventoryMovementHistoryEntry }) {
  const { from, to } = formatMovementTarget(entry);
  return (
    <>
      <TableCell className="text-muted-foreground">{formatBerlinDateTime(entry.createdAt)}</TableCell>
      <MovementTextCell column="item">{entry.itemName}</MovementTextCell>
      <MovementTextCell column="place">
        <MovementEndLabel end={from} />
      </MovementTextCell>
      <MovementTextCell column="place">
        <MovementEndLabel end={to} />
      </MovementTextCell>
      <TableCell>{INVENTORY_HISTORY_KIND_LABELS[entry.kind]}</TableCell>
      <TableCell numeric>{formatStockQuantity(entry.quantityBefore)}</TableCell>
      <TableCell numeric>{movementQuantity(entry)}</TableCell>
      <TableCell numeric>{formatStockQuantity(entry.quantityAfter)}</TableCell>
      <MovementTextCell column="person">{entry.actorName ?? '—'}</MovementTextCell>
      <MovementTextCell column="reason">{entry.reason ?? '—'}</MovementTextCell>
    </>
  );
}
