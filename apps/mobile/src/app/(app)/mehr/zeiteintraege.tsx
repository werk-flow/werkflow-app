import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { TIME_ACTIVITY_LABELS } from '@werkflow/copy/clock-actions';
import {
  intervalDurationLabel,
  intervalSpanLabel,
  TIME_ENTRY_STATUS_LABELS,
} from '@werkflow/copy/time-entries';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { OwnTimePage, Section } from '@/components/own-time/own-time-page';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonLine } from '@/components/ui/skeleton-line';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import {
  ADDED_LATER,
  CORRECT,
  CORRECT_END,
  dateRange,
  ENTRIES_FAILED,
  jobLabel,
  NO_ENTRIES,
  REVIEW_LABELS,
} from '@/own-time-messages';
import { correctableEdges, reviewOf, type OwnActivity, type OwnTimeView } from '@/own-time/own-time';
import { useOwnTime } from '@/session/phone-session';

const STATUS_PILLS = {
  approved: null,
  pending: 'waiting',
  rejected: 'problem',
  pending_delete: 'waiting',
} as const;

const styles = StyleSheet.create({
  row: { paddingVertical: 12 },
  activity: { gap: 6 },
  // The words of a button stand where the row's do.
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginLeft: -8, marginBottom: -8 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
});

/**
 * One activity: from when to when and how long, its job, what the office decides or decided about it, and
 * the ways to correct it.
 */
function ActivityRow({ activity, time }: { activity: OwnActivity; time: OwnTimeView }) {
  const router = useRouter();
  const { filed } = useOwnTime();
  const pill = STATUS_PILLS[activity.status];
  const review = reviewOf(activity, filed);
  const job = activity.jobId && time.jobs.find(({ id }) => id === activity.jobId);
  const edges = review === 'in_review' ? [] : correctableEdges(activity, time);
  const notes = [
    ...(activity.start?.isManual || activity.end?.isManual ? [ADDED_LATER] : []),
    ...(review === 'month_closed' ? [REVIEW_LABELS.month_closed] : []),
  ];
  return (
    <View className="border-b border-border" style={styles.row}>
      <View accessible style={styles.activity}>
        <View style={styles.line}>
          <Text weight="semibold">{TIME_ACTIVITY_LABELS[activity.kind]}</Text>
          <Text>{intervalSpanLabel(activity)}</Text>
          <Text tone="quiet">{intervalDurationLabel(activity)}</Text>
        </View>
        {job && <Text tone="quiet">{jobLabel(job)}</Text>}
        {(pill || review === 'in_review') && (
          <View style={styles.line}>
            {pill && <StatusPill state={pill} label={TIME_ENTRY_STATUS_LABELS[activity.status]} />}
            {review === 'in_review' && <StatusPill state="waiting" label={REVIEW_LABELS.in_review} />}
          </View>
        )}
        {notes.length > 0 && (
          <Text size="hint" tone="quiet">
            {notes.join(' · ')}
          </Text>
        )}
      </View>
      {edges.length > 0 && (
        <View style={styles.actions}>
          {edges.map((entry) => {
            const edge = entry === activity.start ? 'start' : 'end';
            const label = edge === 'end' && activity.start ? CORRECT_END : CORRECT;
            return (
              <Button
                key={edge}
                variant="quiet"
                label={label}
                spoken={`${label}, ${TIME_ACTIVITY_LABELS[activity.kind]} ${intervalSpanLabel(activity)}`}
                onPress={() =>
                  router.push({ pathname: '/mehr/zeitkorrektur', params: { activity: activity.id, edge } })
                }
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

const SKELETON = ['a', 'b', 'c'].map((day) => (
  <View key={day}>
    <SkeletonLine width="45%" />
    {['a', 'b'].map((row) => (
      <View key={row} className="border-b border-border" style={[styles.row, styles.activity]}>
        <SkeletonLine width="75%" />
        <SkeletonLine width="55%" />
      </View>
    ))}
  </View>
));

/** The person's recorded days, the newest first, as the web's Verlauf shows an employee theirs. */
export default function ZeiteintraegeScreen() {
  return (
    <OwnTimePage testID="screen-zeiteintraege" failed={ENTRIES_FAILED} skeleton={SKELETON}>
      {(time) => (
        <>
          <Text tone="quiet">{dateRange(time.from, time.to)}</Text>
          {time.days.length === 0 && <EmptyState {...NO_ENTRIES} />}
          {time.days.map(({ date, intervals }) => (
            <Section key={date} title={formatBerlin(date, 'longWeekdayDate')}>
              {intervals.map((activity) => (
                <ActivityRow key={activity.id} activity={activity} time={time} />
              ))}
            </Section>
          ))}
        </>
      )}
    </OwnTimePage>
  );
}
