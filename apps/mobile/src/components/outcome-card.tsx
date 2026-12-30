import { CompareButton, draftConflict } from '@/components/compare-button';
import { canCompare } from '@/customer-decisions/rules';
import { titleOf } from '@/report-messages';
import type { JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { VISIT_OUTCOME_LABELS, visitNotPossibleLine } from '@werkflow/copy/visit-outcome';
import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { DELETE, SEND_AGAIN, SEND_NOW, STORAGE_FAILED } from '@/clock-messages';
import type { JobOutcome } from '@/components/outcome-finish';
import { OutcomeGates } from '@/components/outcome-gates';
import { confirmDeletion, tell } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useShowPart } from '@/components/ui/form-scroll';
import { StatusPill, type PillState } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { WaitingDecision } from '@/components/waiting-decision';
import { VisitSection } from '@/components/visit-section';
import {
  arrivedHint,
  ATTACH_FAILED,
  CHANGE,
  deletionQuestion,
  LIST_FAILED,
  type OutcomeView,
  SEALED,
  YOUR_REPORT,
} from '@/outcome-messages';
import { ARRIVED } from '@/sending-messages';
import {
  bindQuestion,
  deleteOutcome,
  refreshOutcomes,
  resendOutcome,
  sendOutcomes,
  useReports,
  useVisitOutcomes,
} from '@/session/phone-session';
import type { StoredOutcome } from '@/visit-outcome/outcome-store';

/** What the person said about the visit, as the office reads it. */
function detailOf(report: JobVisitOutcomePayload): string | null {
  if (report.outcome === 'partial') return report.openPoint;
  return report.outcome === 'not_possible' ? visitNotPossibleLine(report.reason, report.note) : null;
}

function Card({
  report,
  pill,
  hint,
  children,
}: {
  report: JobVisitOutcomePayload | null;
  pill: { state: PillState; label: string };
  hint: string;
  children?: ReactNode;
}) {
  const detail = report && detailOf(report);
  return (
    <VisitSection title={YOUR_REPORT}>
      <View className="rounded-lg border border-border bg-card" style={styles.card}>
        <View style={styles.head}>
          {report && <Text weight="medium">{VISIT_OUTCOME_LABELS[report.outcome]}</Text>}
          <StatusPill {...pill} />
        </View>
        {detail && <Text>{detail}</Text>}
        <Text tone="quiet">{hint}</Text>
        {children}
      </View>
    </VisitSection>
  );
}

/** A report that lies on this phone: where it stands, what keeps it, and what its person can do. */
function HeldOutcome({
  outcome,
  pack,
  view,
  canEdit,
  showCard,
}: {
  outcome: StoredOutcome;
  pack: FieldWorkPack | null;
  view: OutcomeView;
  canEdit: boolean;
  showCard: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { sending } = useVisitOutcomes();
  const { reports, waiting, failed: unreadable } = useReports();
  const { operationId, jobId, report } = outcome;
  const { state, label, hint, gates, steps } = view;

  /** One action at a time. `task` answers whether the phone's store did it. */
  const run = async (task: () => Promise<boolean>) => {
    setBusy(true);
    setFailed(false);
    setFailed(!(await task()));
    setBusy(false);
  };
  /** The answer stands at the head of this card, which gets shorter with it. */
  const send = (task: () => Promise<boolean>) => {
    showCard();
    void run(task);
  };
  const remove = async () => {
    const current = bindQuestion();
    if (!(await confirmDeletion(deletionQuestion)) || !current()) return;
    await run(async () => {
      const result = await deleteOutcome(operationId);
      if (result === 'sealed') tell(SEALED);
      return result !== false;
    });
  };
  return (
    <Card report={report} pill={{ state, label }} hint={hint}>
      {!unreadable &&
        view.stoppedBy === 'reports' &&
        reports
          ?.filter((item) => item.jobId === jobId && draftConflict(item))
          .map((item) => (
            <CompareButton
              key={item.reportId}
              reportId={item.reportId}
              title={titleOf(item.form?.texts.title ?? '')}
            />
          ))}
      {!unreadable &&
        view.stoppedBy === 'decisions' &&
        waiting
          .filter((item) => item.jobId === jobId && (item.canResend || canCompare(item.refusal)))
          .map((decision) => <WaitingDecision key={decision.reportId} decision={decision} />)}
      <OutcomeGates gates={gates} jobId={jobId} jobNumber={pack?.job.jobNumber ?? null} />
      {failed && <Banner tone="error" message={STORAGE_FAILED} />}
      <View style={styles.actions}>
        {steps.send === 'again' && (
          <Button
            variant="outline"
            label={SEND_AGAIN}
            busy={busy}
            onPress={() => send(() => resendOutcome(operationId))}
          />
        )}
        {steps.send === 'now' && (
          <Button
            variant="outline"
            label={SEND_NOW}
            busy={busy || sending}
            onPress={() => send(() => sendOutcomes().then(() => true))}
          />
        )}
        {canEdit && (
          <Button
            variant="outline"
            label={CHANGE}
            busy={busy}
            onPress={() => router.navigate(`/einsatz/abschluss/${jobId}`)}
          />
        )}
        {steps.remove && <Button variant="danger" label={DELETE} busy={busy} onPress={() => void remove()} />}
      </View>
    </Card>
  );
}

/** A failed read needs a fresh list. A saved report without its operation needs another send. */
export function OutcomeFailure({ jobId }: { jobId?: string }) {
  const { readFailed, failedAttachments, outcomes } = useVisitOutcomes();
  if (readFailed) return <RetryBanner tone="error" message={LIST_FAILED} retry={refreshOutcomes} />;
  const failed = outcomes?.some(
    (item) => (!jobId || item.jobId === jobId) && failedAttachments.has(item.operationId),
  );
  return failed ? <RetryBanner tone="error" message={ATTACH_FAILED} retry={sendOutcomes} /> : null;
}

/** The person's report of this Einsatz, on the phone or with the server. */
export function OutcomeCard({ outcome }: { outcome: JobOutcome }) {
  const card = useRef<ViewInstance>(null);
  const showPart = useShowPart();
  const { jobId, pack, noAnswer, held, last, view, canEdit } = outcome;
  return (
    <>
      {noAnswer !== 'gone' && <OutcomeFailure jobId={jobId} />}
      {/* One place for both, so the card stays in sight when the report it holds arrives. */}
      {(held || last) && (
        <View ref={card}>
          {held && view ? (
            <HeldOutcome
              key={held.operationId}
              outcome={held}
              pack={pack}
              view={view}
              canEdit={canEdit}
              showCard={() => showPart(card.current)}
            />
          ) : last ? (
            <Card
              report={last}
              pill={{ state: 'done', label: ARRIVED }}
              hint={arrivedHint(last.outcome, pack?.executionState)}
            />
          ) : null}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 12 },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
