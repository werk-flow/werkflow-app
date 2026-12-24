import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { OPEN_ON_WEB } from '@/clock-messages';
import { ReportCard } from '@/components/report-card';
import { ReportEditor } from '@/components/report-editor';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { openJobOnWeb } from '@/components/web-pages';
import { ARRIVED, CREATE_REPORT, ON_THIS_DEVICE, titleOf } from '@/report-messages';
import type { StoredReport } from '@/reports/report-store';
import type { OpenReport } from '@/reports/reports';
import { openingReport, startReport, useClock, useDay, usePack, useReports } from '@/session/phone-session';
import { takesWork } from '@/visit-states';

/** What the server took of this job since the app started. */
function Arrived({ jobId, jobNumber }: { jobId: string; jobNumber: string | null }) {
  const arrived = useReports().arrived.filter((report) => report.jobId === jobId);
  if (arrived.length === 0) return null;
  return (
    <View className="rounded-lg border border-border bg-card" style={styles.card}>
      {arrived.map(({ reportId, title }) => (
        <View key={reportId} style={styles.line}>
          <View style={styles.words}>
            <Text weight="medium">{titleOf(title)}</Text>
          </View>
          <StatusPill state="done" label={ARRIVED.label} />
        </View>
      ))}
      <Text tone="quiet">{ARRIVED.hint}</Text>
      <View style={styles.start}>
        <Button variant="link" label={OPEN_ON_WEB} onPress={() => openJobOnWeb(jobNumber)} />
      </View>
    </View>
  );
}

/** The form its person writes in, over what else of theirs waits on this phone. Without a form, the list and the way to a new one. */
export function ReportPage({ jobId, reports }: { jobId: string; reports: readonly StoredReport[] }) {
  const { state: clock } = useClock().shown;
  const { day } = useDay();
  const { pack } = usePack(jobId);
  const activity = clock?.currentActivity;
  const works = activity?.kind === 'work' || activity?.kind === 'callout';
  const startedAt = (works && activity.jobId === jobId && clock?.statusStartedAt) || null;
  const [written, setWritten] = useState<OpenReport | null>(() => openingReport(jobId, startedAt));
  const jobOf = (id: string) => day?.assignments.find((assignment) => assignment.jobId === id);

  const listed = reports.filter(({ reportId }) => reportId !== written?.reportId);
  const list = listed.length > 0 && (
    <View style={styles.list}>
      <Heading size="section">{ON_THIS_DEVICE}</Heading>
      {listed.map((report) => (
        <ReportCard
          key={report.reportId}
          report={report}
          otherJob={report.jobId === jobId ? null : { title: jobOf(report.jobId)?.title ?? null }}
          edit={setWritten}
        />
      ))}
    </View>
  );
  const arrived = <Arrived jobId={jobId} jobNumber={jobOf(jobId)?.jobNumber ?? null} />;
  return written ? (
    <>
      <ReportEditor
        key={written.reportId}
        report={written}
        stored={reports.find(({ reportId }) => reportId === written.reportId) ?? null}
        job={jobOf(written.jobId) ?? null}
        close={() => setWritten(null)}
      />
      {arrived}
      {list}
    </>
  ) : (
    <>
      {list}
      {arrived}
      {/* Without a pack the phone does not know the job's state, and the server decides. */}
      {(!pack || takesWork(pack.executionState)) && (
        <Button label={CREATE_REPORT} onPress={() => setWritten(startReport(jobId, startedAt))} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  card: { gap: 12, padding: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  words: { flexGrow: 1, flexShrink: 1 },
  start: { alignItems: 'flex-start' },
});
