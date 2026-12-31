import type { ReactElement, ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Badge } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { skeletonProps } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** A period whose numbers stand in one column, on a phone in one panel. The running one counts up to now. */
type NumberPeriod = { id: string; title: string; range: string; running: boolean };

type NumberRow = {
  id: string;
  label: string;
  /** The sum of its group stands out. */
  total?: boolean | undefined;
  /** One for each period, in the same order: the number, and the counts behind a share. */
  cells: readonly { value: string; detail?: string }[];
};

type NumberGroup = { id: string; title: string; hint: string; rows: readonly NumberRow[] };

/** The label stays in view while the periods scroll sideways inside the table's region. */
const LABEL_CLASS = 'sticky left-0 min-w-56 bg-background px-0 pr-3';
/** A label stays on one line where the table has room for it, and wraps on a narrow tablet. */
const LABEL_LINE = { width: 'max-content', maxWidth: '30vw' };
/**
 * Every period takes the same width: room for the running one's „bis jetzt“, and for the longest counts of
 * any period, which would otherwise widen their own column alone. A character of counts takes under 0.6em.
 */
function periodWidth(groups: readonly NumberGroup[]) {
  const longest = Math.max(
    0,
    ...groups.flatMap(({ rows }) =>
      rows.flatMap(({ cells }) => cells.map(({ detail }) => detail?.length ?? 0)),
    ),
  );
  return {
    minWidth: `max(var(--spacing) * 26, var(--text-xs) * ${(longest * 0.6).toFixed(1)} + var(--spacing) * 4)`,
  };
}
/** As many panels as fill a phone while the numbers load. */
const LOADING_PANELS = 2;

/** The content, or a bar of its exact size while it loads. A plain function: a table has hundreds of them. */
function shown(loading: boolean, content: ReactNode, className?: string): ReactNode {
  if (!loading) return content;
  return (
    <div {...skeletonProps(cn('w-fit', className))}>
      <div className="invisible">{content}</div>
    </div>
  );
}

function periodValue({ value, detail }: NumberRow['cells'][number], total: boolean | undefined) {
  return (
    <div className="text-right whitespace-nowrap tabular-nums">
      <div className={cn(total && 'font-semibold')}>{value}</div>
      {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
    </div>
  );
}

function groupTitle({ title, hint }: NumberGroup, loading: boolean) {
  return (
    <>
      {shown(
        loading,
        <SectionTitle as="h2" className="text-foreground">
          {title}
        </SectionTitle>,
      )}
      {shown(loading, <p className="text-xs font-normal text-muted-foreground">{hint}</p>, 'mt-0.5')}
    </>
  );
}

function periodPanel(
  { title, range, running }: NumberPeriod,
  index: number,
  groups: readonly NumberGroup[],
  loading: boolean,
) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        {shown(
          loading,
          <SectionTitle as="h2" className="text-foreground">
            {title}
          </SectionTitle>,
        )}
        {shown(
          loading,
          <div className="flex items-center gap-2 text-xs whitespace-nowrap tabular-nums text-muted-foreground">
            {range}
            {running && <Badge variant="outline">Bis jetzt</Badge>}
          </div>,
        )}
      </div>
      {groups.map((group) => (
        <div key={group.id} className="mt-4">
          {shown(loading, <SectionTitle fact>{group.title}</SectionTitle>)}
          {/* Once is enough: the first panel explains the groups for every one below it. */}
          {index === 0 &&
            shown(loading, <p className="text-xs text-muted-foreground">{group.hint}</p>, 'mt-0.5')}
          <dl className="mt-1.5 text-sm">
            {group.rows.map(({ id, label, total, cells }) => {
              const cell = cells[index];
              return (
                <div
                  key={id}
                  className={cn(
                    'flex items-start justify-between gap-3 py-1',
                    total && 'mt-1 border-t pt-2 font-semibold',
                  )}
                >
                  <dt className="min-w-0 wrap-anywhere">{shown(loading, label)}</dt>
                  <dd className="shrink-0">{cell && shown(loading, periodValue(cell, total))}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </>
  );
}

/** A group's title over all columns, and its rows. */
function groupBody(group: NumberGroup, periods: readonly NumberPeriod[], loading: boolean) {
  return (
    <TableBody key={group.id}>
      <TableRow>
        <TableHead scope="rowgroup" colSpan={periods.length + 1} className="h-auto px-0 pb-2.5">
          <div className="sticky left-0 mt-7 w-fit">{groupTitle(group, loading)}</div>
        </TableHead>
      </TableRow>
      {group.rows.map(({ id, label: rowLabel, total, cells }) => {
        const content = (
          <>
            <TableHead
              scope="row"
              className={cn(
                LABEL_CLASS,
                'h-auto py-2 text-sm text-foreground',
                total ? 'font-semibold' : 'font-normal',
              )}
            >
              <div style={LABEL_LINE}>{shown(loading, rowLabel)}</div>
            </TableHead>
            {periods.map((period, index) => {
              const cell = cells[index];
              return (
                <TableCell key={period.id} numeric>
                  {cell && shown(loading, periodValue(cell, total), 'ml-auto')}
                </TableCell>
              );
            })}
          </>
        );
        return loading ? (
          <TableRow key={id} skeleton>
            {content}
          </TableRow>
        ) : (
          <TableRow key={id}>{content}</TableRow>
        );
      })}
    </TableBody>
  );
}

/**
 * The same numbers for several periods: a table with one column per period, on a phone one panel per period
 * with every number of the table. While they load, `loading` draws the passed content unseen, as bars of its size.
 */
export function NumberTable({
  label,
  rowHeader,
  periods,
  groups,
  loading = false,
}: {
  /** Names the table's scroll region. */
  label: string;
  /** The header of the label column. */
  rowHeader: string;
  periods: readonly NumberPeriod[];
  groups: readonly NumberGroup[];
  loading?: boolean;
}): ReactElement {
  const width = periodWidth(groups);
  return (
    <>
      <div className="grid gap-3.5 md:hidden">
        {(loading ? periods.slice(0, LOADING_PANELS) : periods).map((period, index) => {
          const panel = periodPanel(period, index, groups, loading);
          return loading ? (
            <ListRow key={period.id} variant="panel" skeleton className="block">
              {panel}
            </ListRow>
          ) : (
            <ListRow key={period.id} variant="panel" className="block" rowId={period.id}>
              {panel}
            </ListRow>
          );
        })}
      </div>
      <div className="hidden md:block">
        <Table scrollLabel={label}>
          <TableHeader>
            <TableRow>
              <TableHead className={LABEL_CLASS}>{rowHeader}</TableHead>
              {periods.map(({ id, title, range, running }) => (
                <TableHead key={id} numeric className="h-auto py-2" style={width}>
                  {shown(
                    loading,
                    <>
                      <div className="font-normal">
                        <span className={running ? 'font-semibold text-foreground' : 'font-medium'}>
                          {title}
                        </span>
                        {running && ' bis jetzt'}
                      </div>
                      <div className="font-normal">{range}</div>
                    </>,
                    'ml-auto',
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          {groups.map((group) => groupBody(group, periods, loading))}
        </Table>
      </div>
    </>
  );
}
