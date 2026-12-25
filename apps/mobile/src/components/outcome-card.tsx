import type { JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { VISIT_OUTCOME_LABELS, visitNotPossibleLine } from '@werkflow/copy/visit-outcome';
import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { DELETE, SEND_AGAIN, SEND_NOW, STORAGE_FAILED } from '@/clock-messages';
import { OutcomeGates } from '@/components/outcome-gates';
import { confirmDeletion } from '@/components/questions';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useShowPart } from '@/components/ui/screen';
import { StatusPill, type PillState } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { VisitSection } from '@/components/visit-section';
import {
  ARRIVED_HINTS,
  CHANGE,
  deletionQuestion,
  LIST_FAILED,
  outcomeView,
  YOUR_REPORT,
} from '@/outcome-messages';
import { ARRIVED } from '@/sending-messages';
import {
  deleteOutcome,
  refreshOutcomes,
  resendOutcome,
  sendOutcomes,
  useUnsentTime,
  useVisitOutcomes,
} from '@/session/phone-session';
import type { StoredOutcome } from '@/visit-outcome/outcome-store';
import { takesWork } from '@/visit-states';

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
  showCard,
}: {
  outcome: StoredOutcome;
  pack: FieldWorkPack | null;
  showCard: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { sending } = useVisitOutcomes();
  const timeStopped = useUnsentTime().view?.status === 'stopped';
  const { operationId, jobId, report } = outcome;
  const { state, label, hint, gates, steps } = outcomeView(outcome, sending, {
    state: pack?.executionState ?? null,
    timeStopped,
  });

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
    if (await confirmDeletion(deletionQuestion)) await run(() => deleteOutcome(operationId));
  };
  return (
    <Card report={report} pill={{ state, label }} hint={hint}>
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
        {steps.change && pack && takesWork(pack.executionState) && (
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

/** The person's report of this Einsatz, on the phone or with the server; nothing while there is none. */
export function OutcomeCard({ jobId, pack }: { jobId: string; pack: FieldWorkPack | null }) {
  const card = useRef<ViewInstance>(null);
  const showPart = useShowPart();
  const { outcomes, arrived, failed } = useVisitOutcomes();
  const held = outcomes?.find((outcome) => outcome.jobId === jobId);
  const last = arrived.findLast(({ report }) => report.jobId === jobId)?.report;
  return (
    <>
      {failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshOutcomes} />}
      {/* One place for both, so the card stays in sight when the report it holds arrives. */}
      {(held || last) && (
        <View ref={card}>
          {held ? (
            <HeldOutcome
              key={held.operationId}
              outcome={held}
              pack={pack}
              showCard={() => showPart(card.current)}
            />
          ) : last ? (
            <Card report={last} pill={{ state: 'done', label: ARRIVED }} hint={ARRIVED_HINTS[last.outcome]} />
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
