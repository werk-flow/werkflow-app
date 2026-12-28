import Link from 'next/link';
import type { ReactNode } from 'react';
import { ListResultRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  ADJUSTMENT_KIND_LABELS,
  FINDING_LABELS,
  formatMinutes,
  formatPeriod,
} from '@/lib/time-accounts/presentation';
import type { TimeAccountOverview } from '@/lib/time-accounts/overview-queries';
import { TIME_ACCOUNT_RULES } from '@/lib/time-accounts/period-finding-groups';
import { formatGermanDate } from '@/lib/utils';
import { TimePeriodStateBadge } from './time-period-state-badge';
import { BalancePanel, TimeListFrame, TimeTable } from './time-list-frame';

type AccountPeriod = TimeAccountOverview['periods'][number];
type AccountEvent = TimeAccountOverview['events'][number];

const MONTHS = 'Monatswerte';
const MOVEMENTS = 'Kontobewegungen';
const BALANCE = 'Aktueller Saldo';
const ACCOUNT_PERIOD_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'month', header: 'Monat' },
  { id: 'target', header: 'Soll', numeric: true },
  { id: 'credited', header: 'Gewertet', numeric: true },
  { id: 'delta', header: 'Differenz', numeric: true },
  { id: 'state', header: 'Status' },
];

function monthValues({ outcome }: AccountPeriod) {
  if (outcome.computed)
    return {
      target: formatMinutes(outcome.targetMinutes, { showPlus: false }),
      credited: formatMinutes(outcome.creditedMinutes, { showPlus: false }),
      delta: formatMinutes(outcome.periodDeltaMinutes),
      note: null,
    };
  const missing = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">nicht berechnet</span>
    </>
  );
  return {
    target: missing,
    credited: missing,
    delta: missing,
    note: (
      <p className="text-xs font-normal text-muted-foreground">
        Nicht berechnet: {outcome.causes.map((cause) => FINDING_LABELS[cause]).join(' · ')}
      </p>
    ),
  };
}

function accountMonth(period: AccountPeriod) {
  const title = formatPeriod(period.startDate);
  const status = <TimePeriodStateBadge state={period.state} />;
  const { target, credited, delta, note } = monthValues(period);
  return {
    phone: (
      <ListResultRow
        key={period.id}
        title={title}
        status={status}
        meta={
          <div className="tabular-nums">
            {note}
            <span className="whitespace-nowrap">Soll {target}</span> ·{' '}
            <span className="whitespace-nowrap">Gewertet {credited}</span>
            <p className="text-sm text-foreground">Differenz {delta}</p>
          </div>
        }
      />
    ),
    table: (
      <TableRow key={period.id}>
        <TableCell>
          <span className="font-semibold">{title}</span>
          {note}
        </TableCell>
        <TableCell numeric>{target}</TableCell>
        <TableCell numeric>{credited}</TableCell>
        <TableCell numeric>{delta}</TableCell>
        <TableCell>{status}</TableCell>
      </TableRow>
    ),
  };
}

function accountPlaceholder(index: number) {
  return (
    <ListResultRow
      key={index}
      loading
      title={null}
      status={<span className="text-sm">Vorbereitet</span>}
      meta={
        <div>
          Gewertet 160:00 Std.<p className="text-sm">Differenz +1:00 Std.</p>
        </div>
      }
    />
  );
}

function TimeAccountPeriodList({ periods }: { periods: AccountPeriod[] | null }) {
  if (periods?.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Monatswerte"
        reason="Das Büro hat noch keinen Monat für dich vorbereitet."
        nextStep="Danach stehen hier deine Monatswerte."
      />
    );
  const rows = periods?.map(accountMonth);
  return (
    <TimeTable
      label={MONTHS}
      header={<ColumnsTableHeader columns={ACCOUNT_PERIOD_COLUMNS} />}
      phone={rows ? rows.map((row) => row.phone) : Array.from({ length: 4 }, (_, i) => accountPlaceholder(i))}
    >
      {rows ? rows.map((row) => row.table) : <SkeletonRows columns={ACCOUNT_PERIOD_COLUMNS} rows={4} />}
    </TimeTable>
  );
}

function accountMovement(event: AccountEvent) {
  const label = Object.entries(ADJUSTMENT_KIND_LABELS).find(([kind]) => kind === event.kind)?.[1];
  const title =
    event.kind === 'period_close' ? `Periodenabschluss ${formatPeriod(event.effectiveDate)}` : event.reason;
  return (
    <ListResultRow
      key={event.id}
      title={title}
      status={<span className="text-sm tabular-nums whitespace-nowrap">{formatMinutes(event.minutes)}</span>}
      meta={`${label ? label + ' · ' : ''}${formatGermanDate(event.effectiveDate)}`}
    />
  );
}

function TimeAccountEventList({ events }: { events: AccountEvent[] | null }) {
  if (events?.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Kontobewegungen"
        reason="Auf deinem Zeitkonto wurde noch nichts korrigiert, ausgezahlt oder gestrichen."
        nextStep="Jede solche Buchung erscheint hier."
      />
    );
  return (
    <div className="divide-y">
      {events
        ? events.map(accountMovement)
        : Array.from({ length: 4 }, (_, index) => (
            <ListResultRow
              key={index}
              title={null}
              loading
              status={<span className="text-sm">+1:30 Std.</span>}
              meta="Korrektur · 01.11.2026"
            />
          ))}
    </div>
  );
}

function accountFigure(account: TimeAccountOverview['account'], isAdmin: boolean) {
  if (!account) {
    const title = 'Noch kein Zeitkonto';
    const reason = 'Dein Zeitkonto wurde noch nicht eröffnet. Deine Zeiten werden trotzdem erfasst.';
    return isAdmin ? (
      <EmptyState
        title={title}
        reason={reason}
        action={
          <Button size="sm" variant="outline" asChild>
            <Link href={TIME_ACCOUNT_RULES.href}>{TIME_ACCOUNT_RULES.label}</Link>
          </Button>
        }
      />
    ) : (
      <EmptyState title={title} reason={reason} nextStep="Ein Admin eröffnet es unter „Regeln & Export“." />
    );
  }
  return (
    <BalancePanel
      label={BALANCE}
      value={formatMinutes(account.currentBalanceMinutes)}
      date={`Eröffnet am ${formatGermanDate(account.openedOn)}`}
    />
  );
}

function AccountFrame({
  figure,
  overview,
  olderMonths,
  olderEvents,
}: {
  figure: ReactNode;
  overview: TimeAccountOverview | null;
  olderMonths?: string;
  olderEvents?: string;
}) {
  return (
    <TimeListFrame
      figures={figure}
      detail={
        <Section
          title={MOVEMENTS}
          state={{
            kind: 'ready',
            content: (
              <>
                <TimeAccountEventList events={overview?.events ?? null} />
                {olderEvents && <p className="text-action text-muted-foreground">{olderEvents}</p>}
              </>
            ),
          }}
        />
      }
    >
      <Section
        title={MONTHS}
        state={{
          kind: 'ready',
          content: (
            <>
              <TimeAccountPeriodList periods={overview?.periods ?? null} />
              {olderMonths && <p className="text-action text-muted-foreground">{olderMonths}</p>}
            </>
          ),
        }}
      />
    </TimeListFrame>
  );
}

export function TimeAccountOverviewContent({
  overview,
  isAdmin,
  olderMonths = '',
  olderEvents = '',
}: {
  overview: TimeAccountOverview;
  isAdmin: boolean;
  olderMonths?: string;
  olderEvents?: string;
}) {
  return (
    <AccountFrame
      olderMonths={olderMonths}
      olderEvents={olderEvents}
      overview={overview}
      figure={accountFigure(overview.account, isAdmin)}
    />
  );
}

export function TimeAccountSkeleton() {
  return <AccountFrame overview={null} figure={<BalancePanel label={BALANCE} />} />;
}
