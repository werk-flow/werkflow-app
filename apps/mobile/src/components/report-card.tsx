import { CompareButton, draftConflict } from '@/components/compare-button';
import { WORK_ARTIFACT_KIND_LABELS } from '@werkflow/copy/work-artifacts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  DECISION_STOPPED,
  decisionLine,
  PHOTO_REPAIR,
  REOPEN,
  REOPEN_QUESTION,
  WAITING_HERE,
} from '@/decision-messages';
import { DELETE, SEND_AGAIN, SEND_NOW, STORAGE_FAILED } from '@/clock-messages';
import { confirmDeletion } from '@/components/questions';
import { ReportPhotos } from '@/components/report-photos';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import {
  deletionQuestion,
  EDIT,
  OTHER_JOB,
  photoCount,
  reportView,
  titleOf,
  UNREADABLE_TITLE,
} from '@/report-messages';
import type { StoredReport } from '@/reports/report-store';
import type { OpenReport } from '@/reports/reports';
import {
  bindQuestion,
  deleteReport,
  openReport,
  reportDecisions,
  resendReport,
  sendReports,
  usePack,
  useReports,
} from '@/session/phone-session';

/** A report on this phone that is not open: where it stands, what happens next, and what its person can do. */
export function ReportCard({
  report,
  otherJob,
  edit,
}: {
  report: StoredReport;
  /** Whether it is of another job than the screen's, so it names its own. */
  otherJob: boolean;
  edit: (report: OpenReport) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { reportId, form, photos, decision } = report;
  const { sending, failed: unreadable } = useReports();
  const { noAnswer } = usePack(report.jobId, false);
  const visible = !unreadable && noAnswer !== 'gone' && decision?.edit !== 'forbidden';
  const { state, label, hint, steps } = reportView(report, sending);

  /** One action at a time. `task` answers whether the phone's store did it. */
  const run = async (task: () => Promise<boolean>) => {
    setBusy(true);
    setFailed(false);
    setFailed(!(await task()));
    setBusy(false);
  };
  const open = async () => {
    const opened = await openReport(reportId);
    if (opened) edit(opened);
    return opened !== null;
  };
  const reopen = async () => {
    const current = bindQuestion();
    if (!decision || !(await confirmDeletion(REOPEN_QUESTION)) || !current()) return;
    await run(
      async () => (await reportDecisions.reopen(reportId, decision.operationId)) && current() && open(),
    );
  };
  const renew = visible && form && decision?.edit === 'discard_and_renew';
  const remove = async () => {
    const current = bindQuestion();
    if ((await confirmDeletion(deletionQuestion(report))) && current())
      await run(() => deleteReport(reportId, report.decision?.operationId));
  };
  const about = [
    form && WORK_ARTIFACT_KIND_LABELS[form.kind],
    photos.length > 0 && photoCount(photos.length),
    otherJob && (form?.jobLabel ?? OTHER_JOB),
  ].filter((part) => typeof part === 'string');
  return (
    <View className="rounded-lg border border-border bg-card" style={styles.card}>
      <View style={styles.head}>
        <View style={styles.words}>
          <Text weight="medium">{form ? titleOf(form.texts.title) : UNREADABLE_TITLE}</Text>
          {about.length > 0 && (
            <Text size="hint" tone="quiet">
              {about.join(' · ')}
            </Text>
          )}
        </View>
        <StatusPill state={state} label={label} />
      </View>
      <Text tone="quiet">{hint}</Text>
      {decision && (
        <>
          {visible && <Text weight="medium">{decisionLine(decision.answer)}</Text>}
          {report.state === 'stopped' ? (
            <Text tone="danger">{DECISION_STOPPED}</Text>
          ) : (
            <Text>{WAITING_HERE}</Text>
          )}
          {renew && photos.some((photo) => photo.state === 'stopped') && (
            <Text tone="danger">{PHOTO_REPAIR}</Text>
          )}
        </>
      )}
      <ReportPhotos photos={photos} parent={report.state} editable={steps.edit} />
      {failed && <Banner tone="error" message={STORAGE_FAILED} />}
      <View style={styles.actions}>
        {visible && draftConflict(report) && (
          <CompareButton reportId={reportId} title={titleOf(form?.texts.title ?? '')} />
        )}
        {renew && <Button variant="outline" label={REOPEN} busy={busy} onPress={() => void reopen()} />}
        {steps.edit && <Button variant="outline" label={EDIT} busy={busy} onPress={() => void run(open)} />}
        {steps.send === 'now' && (
          <Button
            variant="outline"
            label={SEND_NOW}
            busy={busy || state === 'sending'}
            onPress={() => void run(() => sendReports().then(() => true))}
          />
        )}
        {steps.send === 'again' && (
          <Button
            variant="outline"
            label={SEND_AGAIN}
            busy={busy}
            onPress={() => void run(() => resendReport(reportId))}
          />
        )}
        {steps.remove && <Button variant="danger" label={DELETE} busy={busy} onPress={() => void remove()} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 12 },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  words: { flexShrink: 1, gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
