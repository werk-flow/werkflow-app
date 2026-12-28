import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
import { TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { ACCOUNTING_HANDOVER_LABELS } from '@/lib/accounting/months';
import type { AccountingMonth } from '@/lib/accounting/months-read';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { AccountingMonthsTable, OPEN_CHANGE_LABEL } from './accounting-months-skeleton';

export const ACCOUNTING_SETTINGS = '/einstellungen/buchhaltung';

function handoverLabel(row: AccountingMonth, further: boolean) {
  if (row.state === 'open') return further ? 'weitere Übergabe' : null;
  return row.replaces_number === null
    ? `Übergabe ${row.number}`
    : `Übergabe ${row.number}, ersetzt Übergabe ${row.replaces_number}`;
}

function monthRow(row: AccountingMonth, index: number, rows: AccountingMonth[]) {
  // The open remainder comes first, immediately before the batches of the same month.
  const findings = row.state === 'open' ? row.finding_count : null;
  return {
    key: row.state === 'open' ? row.month : row.export_id,
    href: row.state === 'open' ? `/rechnungen/buchhaltung/${row.month.slice(0, 7)}` : null,
    month: formatBerlin(row.month, 'monthYear'),
    handover: handoverLabel(row, rows[index + 1]?.month === row.month),
    since: row.state === 'open' ? null : formatGermanDate(row.state_at),
    count: row.document_count,
    amount: formatEuroCents(row.sum_cents),
    status: (
      <StatusPill domain="accountingHandover" state={row.state}>
        {ACCOUNTING_HANDOVER_LABELS[row.state]}
      </StatusPill>
    ),
    marker: findings !== null && findings > 0 && (
      <Marker name="review" secondary>
        {findings} {findings === 1 ? 'Punkt' : 'Punkte'} zu klären
      </Marker>
    ),
  };
}

export function AccountingMonthRows({ months }: { months: AccountingMonth[] }) {
  const rows = months.map(monthRow);
  return (
    <>
      <ListPageRows composed>
        {rows.map((row) => (
          <ListResultRow
            key={row.key}
            {...(row.href && { link: { href: row.href, prefetch: false } })}
            title={row.month}
            status={row.status}
            meta={
              <>
                <span className="flex flex-wrap items-center gap-x-2">
                  {row.handover && <span>{row.handover}</span>}
                  {row.since && <span>seit {row.since}</span>}
                  <span>
                    {row.count} {row.count === 1 ? 'Beleg' : 'Belege'}
                  </span>
                  {row.marker}
                </span>
                <span className="flex w-full flex-wrap justify-between gap-x-2">
                  <span>{OPEN_CHANGE_LABEL}</span>
                  <span className="font-semibold whitespace-nowrap text-foreground tabular-nums">
                    {row.amount}
                  </span>
                </span>
              </>
            }
          />
        ))}
      </ListPageRows>
      <AccountingMonthsTable>
        {rows.map((row) => (
          <TableRow key={row.key}>
            <TableCell identity>
              <p className="font-semibold">
                {row.href ? (
                  <TextLink href={row.href} prefetch={false}>
                    {row.month}
                  </TextLink>
                ) : (
                  row.month
                )}
              </p>
              {row.handover && <p className="text-xs text-muted-foreground">{row.handover}</p>}
              {row.marker}
            </TableCell>
            <TableCell>{row.status}</TableCell>
            <TableCell className="tabular-nums">{row.since}</TableCell>
            <TableCell numeric>{row.count}</TableCell>
            <TableCell numeric>{row.amount}</TableCell>
          </TableRow>
        ))}
      </AccountingMonthsTable>
    </>
  );
}

export function AccountingSettingsNote() {
  return (
    <p className="mt-6 text-action text-muted-foreground">
      Konten und Debitorennummern stehen in den <TextLink href={ACCOUNTING_SETTINGS}>Einstellungen</TextLink>.
    </p>
  );
}
