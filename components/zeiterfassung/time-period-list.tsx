import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListResultRow } from '@/components/shared/list-rows';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatPeriod, PREPARE_PERIOD } from '@/lib/time-accounts/presentation';
import type { TimePeriodListItem } from '@/lib/time-accounts/queries';
import { formatGermanDate } from '@/lib/utils';
import { TimePeriodStateBadge } from './time-period-state-badge';
import { TimeTable, TimeTableLink, TimeListFrame, TimeListAction } from './time-list-frame';

const TIME_PERIOD_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'period',
    header: 'Monat',
    skeleton: (
      <Skeleton>
        <div className="invisible">
          November 2026<p className="text-xs">01.11.2026 – 30.11.2026</p>
        </div>
      </Skeleton>
    ),
  },
  { id: 'state', header: 'Status' },
  { id: 'employees', header: 'Mitarbeitende', numeric: true },
  { id: 'findings', header: 'Prüfhinweise' },
];

function findingText(period: TimePeriodListItem): string {
  const count = `${period.findingCount} ${period.findingCount === 1 ? 'Hinweis' : 'Hinweise'}`;
  return period.blockingCount > 0 ? `${count} · ${period.blockingCount} blockierend` : count;
}

function periodRow(period: TimePeriodListItem) {
  const title = formatPeriod(period.startDate);
  const href = `/zeiterfassung/perioden/${period.id}`;
  const range = `${formatGermanDate(period.startDate)} – ${formatGermanDate(period.endDate)}`;
  const status = <TimePeriodStateBadge state={period.state} />;
  const findings = findingText(period);
  return {
    phone: (
      <ListResultRow
        key={period.id}
        link={{ href, 'aria-label': title }}
        title={title}
        status={status}
        subtitle={range}
        meta={`${period.employeeCount} Mitarbeitende · ${findings}`}
      />
    ),
    table: (
      <TableRow key={period.id} interactive>
        <TableCell identity>
          <TimeTableLink href={href}>{title}</TimeTableLink>
          <p className="text-xs text-muted-foreground">{range}</p>
        </TableCell>
        <TableCell>{status}</TableCell>
        <TableCell numeric>{period.employeeCount}</TableCell>
        <TableCell>{findings}</TableCell>
      </TableRow>
    ),
  };
}
const ROWS = 5;
export function TimePeriodList({
  periods,
  isOffice,
}: {
  periods: TimePeriodListItem[] | null;
  isOffice: boolean;
}) {
  if (periods?.length === 0)
    return (
      <EmptyState
        title="Noch keine Perioden"
        reason="Eine Periode ist ein Monat, den du prüfst und für die Lohnabrechnung abschließt."
        nextStep={
          isOffice ? 'Bereite den ersten Monat vor.' : 'Bitte das Büro, den ersten Monat vorzubereiten.'
        }
      />
    );
  const rows = periods?.map(periodRow);
  return (
    <TimeTable
      label="Perioden"
      header={<ColumnsTableHeader columns={TIME_PERIOD_COLUMNS} />}
      phone={
        rows
          ? rows.map((row) => row.phone)
          : Array.from({ length: ROWS }, (_, i) => (
              <ListResultRow
                key={i}
                loading
                link={{ href: '#' }}
                title={null}
                status={<span className="text-sm">Vorbereitet</span>}
                subtitle="01.11.2026 – 30.11.2026"
                meta="8 Mitarbeitende · 15 Hinweise · 1 blockierend"
              />
            ))
      }
    >
      {rows ? (
        rows.map((row) => row.table)
      ) : (
        <SkeletonRows columns={TIME_PERIOD_COLUMNS} rows={ROWS} interactive />
      )}
    </TimeTable>
  );
}

export function TimePeriodsSkeleton() {
  return (
    <TimeListFrame>
      <TimeListAction>
        <ButtonSkeleton size="form-submit">
          <svg />
          {PREPARE_PERIOD}
        </ButtonSkeleton>
      </TimeListAction>
      <TimePeriodList periods={null} isOffice={false} />
    </TimeListFrame>
  );
}
