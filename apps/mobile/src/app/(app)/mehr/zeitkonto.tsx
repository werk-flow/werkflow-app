import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { formatMinutes, formatPeriod, PERIOD_STATE_LABELS } from '@werkflow/copy/time-account';
import { StyleSheet, View } from 'react-native';
import { OwnTimePage, Section } from '@/components/own-time/own-time-page';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonLine } from '@/components/ui/skeleton-line';
import { StatusPill } from '@/components/ui/status-pill';
import { KeyFigure, Text } from '@/components/ui/text';
import {
  ACCOUNT_FAILED,
  BALANCE_LABEL,
  BOOKINGS_TITLE,
  MONTH_FIGURES,
  MONTHS_TITLE,
  NO_ACCOUNT,
  NO_BOOKINGS,
  NO_MONTHS,
  NOT_CALCULATED,
  notCalculated,
  olderBookings,
  olderMonths,
  openedOn,
} from '@/own-time-messages';
import type { OwnTimeAccount } from '@/own-time/own-time';

const STATE_PILLS = { prepared: 'waiting', closed: 'done', reopened: 'waiting' } as const;

const styles = StyleSheet.create({
  row: { gap: 6, paddingVertical: 12 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
  },
  words: { flexShrink: 1 },
});

function MonthRow({ month }: { month: OwnTimeAccount['periods'][number] }) {
  const { startDate, state, outcome } = month;
  return (
    <View className="border-b border-border" style={styles.row}>
      <View accessible style={styles.line}>
        <Text weight="semibold">{formatPeriod(startDate)}</Text>
        <StatusPill state={STATE_PILLS[state]} label={PERIOD_STATE_LABELS[state]} />
      </View>
      {!outcome.computed && <Text tone="quiet">{notCalculated(outcome.causes)}</Text>}
      {MONTH_FIGURES.map(([label, figure]) => {
        const value = outcome.computed ? formatMinutes(outcome[figure]) : null;
        return (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}: ${value ?? NOT_CALCULATED}`}
            style={styles.line}
          >
            <Text tone="quiet">{label}</Text>
            <Text>{value ?? '—'}</Text>
          </View>
        );
      })}
    </View>
  );
}

function BookingRow({ booking }: { booking: OwnTimeAccount['events'][number] }) {
  return (
    <View accessible className="border-b border-border" style={styles.row}>
      <View style={styles.line}>
        <View style={styles.words}>
          <Text weight="semibold">{booking.reason}</Text>
        </View>
        <Text weight="semibold">{formatMinutes(booking.minutes)}</Text>
      </View>
      <Text tone="quiet">{formatBerlin(booking.effectiveDate, 'date')}</Text>
    </View>
  );
}

const SKELETON = (
  <>
    <View style={styles.row}>
      <SkeletonLine width="35%" />
      <SkeletonLine width="50%" />
    </View>
    {['a', 'b', 'c'].map((month) => (
      <View key={month} className="border-b border-border" style={styles.row}>
        <SkeletonLine width="45%" />
        <SkeletonLine width="100%" />
        <SkeletonLine width="100%" />
        <SkeletonLine width="100%" />
      </View>
    ))}
  </>
);

/** The person's own balance, months and account bookings, as the web's Zeitkonto shows them. */
export default function ZeitkontoScreen() {
  return (
    <OwnTimePage testID="screen-zeitkonto" failed={ACCOUNT_FAILED} skeleton={SKELETON}>
      {({ account }) => {
        const older = { months: olderMonths(account), bookings: olderBookings(account) };
        return (
          <>
            {account.account ? (
              <View accessible>
                <Text tone="quiet">{BALANCE_LABEL}</Text>
                <KeyFigure>{formatMinutes(account.account.currentBalanceMinutes)}</KeyFigure>
                <Text tone="quiet">{openedOn(account.account.openedOn)}</Text>
              </View>
            ) : (
              <EmptyState {...NO_ACCOUNT} />
            )}
            <Section title={MONTHS_TITLE}>
              {account.periods.length === 0 && <EmptyState {...NO_MONTHS} />}
              {account.periods.map((month) => (
                <MonthRow key={month.id} month={month} />
              ))}
              {older.months && <Text tone="quiet">{older.months}</Text>}
            </Section>
            <Section title={BOOKINGS_TITLE}>
              {account.events.length === 0 && <EmptyState {...NO_BOOKINGS} />}
              {account.events.map((booking) => (
                <BookingRow key={booking.id} booking={booking} />
              ))}
              {older.bookings && <Text tone="quiet">{older.bookings}</Text>}
            </Section>
          </>
        );
      }}
    </OwnTimePage>
  );
}
