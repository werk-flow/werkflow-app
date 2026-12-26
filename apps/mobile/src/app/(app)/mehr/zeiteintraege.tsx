import { formatBerlin } from '@werkflow/copy/berlin-labels';
import { TIME_ACTIVITY_LABELS } from '@werkflow/copy/clock-actions';
import {
  intervalDurationLabel,
  intervalSpanLabel,
  TIME_ENTRY_STATUS_LABELS,
} from '@werkflow/copy/time-entries';
import { StyleSheet, View } from 'react-native';
import { OwnTimePage, Section } from '@/components/own-time/own-time-page';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonLine } from '@/components/ui/skeleton-line';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import {
  ADDED_LATER,
  dateRange,
  ENTRIES_FAILED,
  jobLabel,
  NO_ENTRIES,
  REVIEW_LABELS,
} from '@/own-time-messages';
import { reviewOf, type OwnActivity } from '@/own-time/own-time';
import { useDay } from '@/session/phone-session';

const STATUS_PILLS = {
  approved: null,
  pending: 'waiting',
  rejected: 'problem',
  pending_delete: 'waiting',
} as const;

const styles = StyleSheet.create({
  row: { gap: 6, paddingVertical: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
});

/** One activity: from when to when and how long, its job, and what the office decides or decided about it. */
function ActivityRow({ activity, job }: { activity: OwnActivity; job: string | null }) {
  const pill = STATUS_PILLS[activity.status];
  const review = reviewOf(activity);
  const notes = [
    ...(activity.start?.isManual || activity.end?.isManual ? [ADDED_LATER] : []),
    ...(review === 'month_closed' ? [REVIEW_LABELS.month_closed] : []),
  ];
  return (
    <View accessible className="border-b border-border" style={styles.row}>
      <View style={styles.line}>
        <Text weight="semibold">{TIME_ACTIVITY_LABELS[activity.kind]}</Text>
        <Text>{intervalSpanLabel(activity)}</Text>
        <Text tone="quiet">{intervalDurationLabel(activity)}</Text>
      </View>
      {job && <Text tone="quiet">{job}</Text>}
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
  );
}

const SKELETON = ['a', 'b', 'c'].map((day) => (
  <View key={day}>
    <SkeletonLine width="45%" />
    {['a', 'b'].map((row) => (
      <View key={row} className="border-b border-border" style={styles.row}>
        <SkeletonLine width="75%" />
        <SkeletonLine width="55%" />
      </View>
    ))}
  </View>
));

/** The person's recorded days, the newest first, as the web's Verlauf shows an employee theirs. */
export default function ZeiteintraegeScreen() {
  // The read names a job by its id alone; the phone knows the jobs of today.
  const visits = useDay().day?.assignments ?? [];
  const jobOf = (jobId: string | null): string | null => {
    const visit = visits.find((assignment) => assignment.jobId === jobId);
    return visit ? jobLabel(visit) : null;
  };
  return (
    <OwnTimePage testID="screen-zeiteintraege" failed={ENTRIES_FAILED} skeleton={SKELETON}>
      {({ from, to, days }) => (
        <>
          <Text tone="quiet">{dateRange(from, to)}</Text>
          {days.length === 0 && <EmptyState {...NO_ENTRIES} />}
          {days.map(({ date, intervals }) => (
            <Section key={date} title={formatBerlin(date, 'longWeekdayDate')}>
              {intervals.map((activity) => (
                <ActivityRow key={activity.id} activity={activity} job={jobOf(activity.jobId)} />
              ))}
            </Section>
          ))}
        </>
      )}
    </OwnTimePage>
  );
}
