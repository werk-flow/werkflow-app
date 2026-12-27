import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { ButtonRow } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { openCall, openRoute } from '@/components/ways-out';
import { CALL, callLabel, NOW_AT, ROUTE, routeLabel, VISIT_STATES } from '@/heute-messages';
import { callOf, visitState, visitTimes } from '@/heute/visits';

const PILLS = { work: 'working', travel: 'travelling', break: 'paused' } as const;

/** One of today's visits: when, what, for whom and where, and the ways to it by road and by phone. */
export function VisitCard({
  visit,
  clock,
}: {
  visit: FieldSyncTodayAssignment;
  clock: LiveClockState | null;
}) {
  const state = visitState(visit.jobId, clock);
  const times = visitTimes(visit);
  const place = visit.siteAddress ?? visit.siteName;
  const call = callOf(visit);
  const ways: ComponentProps<typeof ButtonRow>['buttons'][number][] = [];
  if (visit.siteAddress) {
    const address = visit.siteAddress;
    ways.push({
      label: ROUTE,
      spoken: routeLabel(address),
      symbol: 'navigation',
      variant: 'outline',
      onPress: () => openRoute(address),
    });
  }
  if (call)
    ways.push({
      label: CALL,
      spoken: callLabel(call.name),
      symbol: 'phone',
      variant: 'outline',
      onPress: () => openCall(call),
    });
  return (
    <View className="rounded-lg bg-panel" style={styles.card}>
      <View style={styles.when}>
        {state && <StatusPill state={PILLS[state]} label={VISIT_STATES[state]} />}
        <Text>{state && state !== 'break' ? `${NOW_AT} · ${times}` : times}</Text>
      </View>
      <View style={styles.facts}>
        <Heading size="card">{visit.title}</Heading>
        {visit.customerName && <Text>{visit.customerName}</Text>}
        {place && (
          <View style={styles.place}>
            <View style={styles.pin}>
              <Icon symbol="map-pin" size={15} role="muted-foreground" />
            </View>
            <View style={styles.words}>
              <Text size="button" tone="quiet">
                {place}
              </Text>
            </View>
          </View>
        )}
      </View>
      {ways.length > 0 && <ButtonRow equal buttons={ways} />}
    </View>
  );
}

/** The shape of a visit while the day loads. */
export function VisitPlaceholder() {
  return (
    <View className="rounded-lg bg-panel" style={styles.card}>
      <View className="rounded-sm bg-muted" style={styles.lineShort} />
      <View className="rounded-sm bg-muted" style={styles.lineTitle} />
      <View className="rounded-sm bg-muted" style={styles.lineLong} />
      <View className="rounded-md bg-muted" style={styles.buttons} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16 },
  when: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 22 },
  facts: { gap: 4 },
  place: { flexDirection: 'row', gap: 6 },
  pin: { paddingTop: 3 },
  words: { flex: 1 },
  lineShort: { height: 20, width: '45%' },
  lineTitle: { height: 26, width: '75%' },
  lineLong: { height: 20, width: '60%' },
  buttons: { height: 48 },
});
