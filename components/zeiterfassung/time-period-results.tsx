import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { TableCell, TableRow } from '@/components/ui/table';
import { TimeTable } from './time-list-frame';
import { PeriodNumbers } from './time-period-rows';
import type { PeriodResultRow, PeriodResultValues } from '@/lib/time-accounts/period-results';
import { FINDING_LABELS, formatMinutes } from '@/lib/time-accounts/presentation';
import { formatDuration } from '@/lib/time-tracking/helpers';

const VALUE_TERMS: ReadonlyArray<{ key: keyof PeriodResultValues; term: string }> = [
  { key: 'targetMinutes', term: 'Soll' },
  { key: 'creditedMinutes', term: 'Gewertet' },
  { key: 'periodDeltaMinutes', term: 'Differenz' },
  { key: 'closingBalanceMinutes', term: 'Schlusssaldo' },
];

/** One value of the month, or „—“ while the person could not be calculated: not computed is not zero. */
function ResultValue({ result, valueKey }: { result: PeriodResultRow; valueKey: keyof PeriodResultValues }) {
  if (result.outcome.computed)
    return (
      <>
        {formatMinutes(result.outcome[valueKey], {
          showPlus: valueKey !== 'targetMinutes' && valueKey !== 'creditedMinutes',
        })}
      </>
    );
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">nicht berechnet</span>
    </>
  );
}

/** Why a person's month has no values: the setup gaps the findings above name. */
function UncomputedCause({ result }: { result: PeriodResultRow }) {
  if (result.outcome.computed) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Nicht berechnet: {result.outcome.causes.map((cause) => FINDING_LABELS[cause]).join(' · ')}
    </p>
  );
}

/** Why a Soll is lower: the Berufsschule days, each credited with its normal target. */
function SchoolNote({ result }: { result: PeriodResultRow }) {
  if (result.schoolMinutes === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Berufsschule: <span className="whitespace-nowrap">{formatDuration(result.schoolMinutes)}</span> als
      Tagesziel angerechnet
    </p>
  );
}

function targetSourceLabel(result: PeriodResultRow): string {
  return result.authoritativeTargets ? 'Arbeitsplan' : 'Ersatzwert';
}

const columns: readonly SkeletonColumn[] = [
  {
    id: 'employee',
    header: 'Mitarbeiter/in',
    skeleton: (
      <Skeleton>
        <div className="invisible">
          Anna Beispiel<p className="text-xs">Sollquelle: Arbeitsplan</p>
        </div>
      </Skeleton>
    ),
  },
  ...VALUE_TERMS.map(({ key, term }) => ({ id: key, header: term, numeric: true })),
];
function resultRow(result: PeriodResultRow) {
  const name = (
    <>
      <p className="font-semibold">{result.employeeName}</p>
      <UncomputedCause result={result} />
      <SchoolNote result={result} />
    </>
  );
  const id = result.employeeRecordId;
  const source = targetSourceLabel(result);
  return {
    phone: (
      <ListRow key={id} variant="result">
        {name}
        <PeriodNumbers
          rows={[
            ...VALUE_TERMS.map(({ key, term }) => ({
              label: term,
              value: <ResultValue result={result} valueKey={key} />,
            })),
            { label: 'Sollquelle', value: source },
          ]}
        />
      </ListRow>
    ),
    table: (
      <TableRow key={id}>
        <TableCell>
          {name}
          <p className="text-xs text-muted-foreground">Sollquelle: {source}</p>
        </TableCell>
        {VALUE_TERMS.map(({ key }) => (
          <TableCell key={key} numeric>
            <ResultValue result={result} valueKey={key} />
          </TableCell>
        ))}
      </TableRow>
    ),
  };
}
const COUNT = 5;
export function TimePeriodResults({
  results,
  canPrepare = false,
}: {
  results: readonly PeriodResultRow[] | null;
  canPrepare?: boolean;
}) {
  if (results?.length === 0) {
    const title = 'Keine Monatswerte';
    const reason = 'Für diesen Monat sind keine Werte gespeichert.';
    return canPrepare ? (
      <EmptyState size="compact" title={title} reason={reason} nextStep="Bereite die Periode neu vor." />
    ) : (
      <EmptyState size="compact" title={title} reason={reason} done />
    );
  }
  const rows = results?.map(resultRow);
  return (
    <TimeTable
      label="Monatswerte"
      header={<ColumnsTableHeader columns={columns} />}
      phone={
        rows
          ? rows.map((row) => row.phone)
          : Array.from({ length: COUNT }, (_, i) => (
              <ListRow key={i} skeleton variant="result">
                <Skeleton>
                  <div className="invisible">Anna Beispiel</div>
                </Skeleton>
                <PeriodNumbers
                  rows={[...VALUE_TERMS.map(({ term }) => ({ label: term })), { label: 'Sollquelle' }]}
                />
              </ListRow>
            ))
      }
    >
      {rows ? rows.map((row) => row.table) : <SkeletonRows columns={columns} rows={COUNT} />}
    </TimeTable>
  );
}
