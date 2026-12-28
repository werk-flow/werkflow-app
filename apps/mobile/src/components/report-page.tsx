import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WaitingDecision } from '@/components/waiting-decision';
import { OPEN_ON_WEB } from '@/clock-messages';
import { JobOnWeb } from '@/components/job-on-web';
import { ReportCard } from '@/components/report-card';
import { RetryBanner } from '@/components/retry-banner';
import { ReportEditor } from '@/components/report-editor';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { ARRIVED_HINT, CREATE_REPORT, jobLine, ON_THIS_DEVICE, titleOf } from '@/report-messages';
import { ARRIVED } from '@/sending-messages';
import type { StoredReport } from '@/reports/report-store';
import type { OpenReport } from '@/reports/reports';
import {
  openingReport,
  reloadPack,
  startReport,
  useClock,
  useDay,
  usePack,
  useReports,
} from '@/session/phone-session';
import { NOT_ON_PHONE, NOT_YOURS, PACK_FAILED } from '@/visit-messages';
import { takesWork } from '@/visit-states';

/** Why no new report can start: neither the day nor a report on this phone names the job. */
const UNKNOWN_JOB = { gone: NOT_YOURS.title, offline: NOT_ON_PHONE } as const;

/** What the server took of this job since the app started. */
function Arrived({ jobId, jobNumber, gone }: { jobId: string; jobNumber: string | null; gone: boolean }) {
  const reports = useReports();
  const waiting = reports.waiting.filter((row) => row.jobId === jobId);
  const arrived = reports.arrived.filter(
    (report) =>
      report.jobId === jobId &&
      !reports.reports?.some((row) => row.reportId === report.reportId && row.decision) &&
      !waiting.some((row) => row.reportId === report.reportId),
  );
  if (!arrived.length && !waiting.length) return null;
  const isLost = gone || waiting.some((item) => item.refusal === 'forbidden');
  return (
    <View className="rounded-lg border border-border bg-card" style={styles.card}>
      {waiting.map((decision) => (
        <WaitingDecision key={decision.reportId} decision={decision} gone={gone} />
      ))}
      {arrived.map(({ reportId, title }) => (
        <View key={reportId} style={styles.line}>
          <View style={styles.words}>
            <Text weight="medium">{titleOf(title)}</Text>
          </View>
          <StatusPill state="done" label={ARRIVED} />
        </View>
      ))}
      {!isLost && arrived.length > 0 && <Text tone="quiet">{ARRIVED_HINT}</Text>}
      {!isLost && <JobOnWeb label={OPEN_ON_WEB} jobNumber={jobNumber} />}
    </View>
  );
}

/** The form its person writes in, over what else of theirs waits on this phone. Without a form, the list and the way to a new one. */
export function ReportPage({
  jobId: initialJobId,
  reports,
}: {
  jobId: string;
  reports: readonly StoredReport[];
}) {
  const [jobId, setJobId] = useState(initialJobId);
  const { state: clock } = useClock().shown;
  const { day } = useDay();
  const { pack, noAnswer } = usePack(jobId);
  const activity = clock?.currentActivity;
  const works = activity?.kind === 'work' || activity?.kind === 'callout';
  const startedAt = (works && activity.jobId === jobId && clock?.statusStartedAt) || null;
  const jobOf = (id: string) => day?.assignments.find((assignment) => assignment.jobId === id);
  const here = reports.filter((report) => report.jobId === jobId);
  const job = pack?.job ?? jobOf(jobId);
  const jobLabel =
    job && noAnswer !== 'gone' && (!pack || takesWork(pack.executionState)) ? jobLine(job) : null;
  const [written, setWritten] = useState<OpenReport | null>(() =>
    openingReport({ jobId, jobLabel, startedAt, ownTime: pack?.ownTime }),
  );

  const listed = reports.filter(({ reportId }) => reportId !== written?.reportId);
  const list = listed.length > 0 && (
    <View style={styles.list}>
      <Heading size="section">{ON_THIS_DEVICE}</Heading>
      {listed.map((report) => (
        <ReportCard
          key={report.reportId}
          report={report}
          otherJob={report.jobId !== jobId}
          edit={(opened) => {
            setJobId(opened.jobId);
            setWritten(opened);
          }}
        />
      ))}
    </View>
  );
  const arrived = <Arrived gone={noAnswer === 'gone'} jobId={jobId} jobNumber={job?.jobNumber ?? null} />;
  return written ? (
    <>
      <ReportEditor
        key={written.reportId}
        report={written}
        stored={reports.find(({ reportId }) => reportId === written.reportId) ?? null}
        instructions={pack?.instructions.items ?? jobOf(written.jobId)?.instructions ?? []}
        close={() => {
          setWritten(null);
          setJobId(initialJobId);
        }}
      />
      {arrived}
      {list}
    </>
  ) : (
    <>
      {list}
      {arrived}
      {/* Without a pack the phone does not know the job's state, and the server decides. */}
      {jobLabel !== null && (
        <Button
          // While one of this job lies here, a second one is no proposal.
          variant={here.length > 0 ? 'outline' : 'primary'}
          label={CREATE_REPORT}
          onPress={() => setWritten(startReport({ jobId, jobLabel, startedAt, ownTime: pack?.ownTime }))}
        />
      )}
      {jobLabel === null &&
        here.length === 0 &&
        noAnswer &&
        (noAnswer === 'failed' ? (
          <RetryBanner tone="error" message={PACK_FAILED} retry={() => reloadPack(jobId)} />
        ) : (
          <Text tone="quiet">{UNKNOWN_JOB[noAnswer]}</Text>
        ))}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  card: { gap: 12, padding: 12 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  words: { flexGrow: 1, flexShrink: 1 },
});
