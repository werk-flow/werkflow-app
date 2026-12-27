'use client';

import type { ReactElement } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import type { InventoryMovementHistoryEntry } from '@/lib/inventory/types';
import { INVENTORY_HISTORY_KIND_LABELS, formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { INVENTORY_MOVEMENT_COLUMNS } from './inventory-movement-columns';
import { ListPagination } from '@/components/shared/list-pagination';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { InventoryMovementPage } from '@/lib/inventory/types';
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

function MovementEndLabel({ end }: { end: MovementEnd }) {
  // Keep a work number together when the link wraps after „Auftrag“ or „Projekt“.
  if (end.href)
    return (
      <TextLink href={end.href}>
        {end.label.split(/(\s+)/).map((part, index) =>
          part.includes('-') ? (
            <span key={index} className="inline-block max-w-full underline">
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </TextLink>
    );
  const slash = end.label.indexOf('/');
  return slash < 0 ? (
    <>{end.label}</>
  ) : (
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

function MovementPhoneRow({ entry }: { entry: InventoryMovementHistoryEntry }): ReactElement {
  const { from, to } = formatMovementTarget(entry);
  const change = stockChange(entry);
  return (
    <ListResultRow
      title={entry.itemName}
      status={<span className="shrink-0 text-sm font-semibold tabular-nums">{movementQuantity(entry)}</span>}
      meta={
        <div className="min-w-0 space-y-0.5 wrap-anywhere">
          <p>
            {INVENTORY_HISTORY_KIND_LABELS[entry.kind]} · {formatBerlinDateTime(entry.createdAt)}
          </p>
          <p>
            <MovementEndLabel end={from} /> → <MovementEndLabel end={to} />
          </p>
          {change && <p>{change}</p>}
          {entry.actorName && <p>Von {entry.actorName}</p>}
          {entry.reason && <p>Grund: {entry.reason}</p>}
        </div>
      }
    />
  );
}

function MovementCells({ entry }: { entry: InventoryMovementHistoryEntry }) {
  const { from, to } = formatMovementTarget(entry);
  return (
    <>
      <TableCell className="text-muted-foreground">{formatBerlinDateTime(entry.createdAt)}</TableCell>
      <TableCell identity className="sticky left-0 max-w-56 bg-background font-semibold break-words">
        {entry.itemName}
      </TableCell>
      <TableCell className="max-w-40 text-muted-foreground break-words">
        <MovementEndLabel end={from} />
      </TableCell>
      <TableCell className="max-w-40 text-muted-foreground break-words">
        <MovementEndLabel end={to} />
      </TableCell>
      <TableCell>{INVENTORY_HISTORY_KIND_LABELS[entry.kind]}</TableCell>
      <TableCell numeric>{formatStockQuantity(entry.quantityBefore)}</TableCell>
      <TableCell numeric>{movementQuantity(entry)}</TableCell>
      <TableCell numeric>{formatStockQuantity(entry.quantityAfter)}</TableCell>
      <TableCell className="max-w-40 break-words">{entry.actorName ?? '—'}</TableCell>
      <TableCell className="max-w-56 break-words">{entry.reason ?? '—'}</TableCell>
    </>
  );
}
