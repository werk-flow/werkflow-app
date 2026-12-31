import { JOB_VISIT_NOT_POSSIBLE_REASONS } from '@werkflow/contracts/visit-outcome';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { reportButton, VISIT_NOT_POSSIBLE_LABELS, VISIT_OUTCOME_LABELS } from '@werkflow/copy/visit-outcome';
import { ownClockCountsOnJob } from '@werkflow/domain/own-job-clock';
import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode, type Ref } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { needsReview } from '@/clock/clock';
import { OutcomeGates } from '@/components/outcome-gates';
import { announceToWorker, forWorker } from '@/components/worker-feedback';
import { tell } from '@/components/questions';
import { DictationForm } from '@/components/ui/dictation-row';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useFieldFocus, type FieldHandle } from '@/components/ui/form-scroll';
import { ChoiceRow } from '@/components/ui/list-row';
import { useMarkedFields } from '@/components/ui/marked-fields';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { VisitSection } from '@/components/visit-section';
import { NOTE } from '@/material-messages';
import {
  ALREADY_SENT,
  END_AND_FINISH,
  END_REFUSED,
  NOT_SAVED,
  OPEN_POINT,
  OUTCOME_EFFECTS,
  OUTCOME_PROBLEMS,
  OUTCOME_QUESTION,
  REASON,
  TIME_RUNS_ON,
} from '@/outcome-messages';
import { prepareEnd, pressOutcome, useClock } from '@/session/phone-session';
import {
  knownGates,
  outcomeForm,
  reportOf,
  type OutcomeForm,
  type OutcomeProblem,
} from '@/visit-outcome/outcome-form';
import type { NewOutcome, StoredOutcome } from '@/visit-outcome/outcome-store';
import type { OutcomeSaveResult } from '@/visit-outcome/visit-outcomes';

const OUTCOMES = ['done', 'partial', 'not_possible'] as const;
const TEXT_LIMIT = 1000;

/** Rows to choose from. Each takes the tap over the whole width of the screen. */
function Choices<Choice extends string>({
  ref,
  title,
  choices,
  words,
  chosen,
  busy,
  choose,
  children,
}: {
  ref?: Ref<FieldHandle>;
  title: string;
  choices: readonly Choice[];
  words: Record<Choice, string>;
  chosen: Choice | null;
  busy: boolean;
  choose: (choice: Choice) => void;
  children?: ReactNode;
}) {
  const { field, control } = useFieldFocus<ViewInstance>(ref, 'choice');
  return (
    <VisitSection ref={field} title={title}>
      <View style={styles.wholeWidth}>
        {choices.map((choice, index) => (
          <ChoiceRow
            key={choice}
            ref={index === 0 ? control : null}
            label={words[choice]}
            selected={choice === chosen}
            busy={busy}
            onPress={() => choose(choice)}
          />
        ))}
      </View>
      {children}
    </VisitSection>
  );
}

/** Asks how the Einsatz ended. `held` is the report on this phone that its person changes. */
export function OutcomeEditor({
  jobId,
  pack,
  held,
  canSubmit,
  onSave,
}: {
  jobId: string;
  pack: FieldWorkPack | null;
  held: StoredOutcome | null;
  canSubmit: boolean;
  onSave: (entry: NewOutcome) => Promise<OutcomeSaveResult>;
}) {
  const router = useRouter();
  const clock = useClock().shown.state;
  const [form, setForm] = useState(() => outcomeForm(held?.report ?? null));
  /** What the fields told last: a tap may come before it is drawn. */
  const latest = useRef(form);
  /** One press is one report, however often it is saved. */
  const pressed = useRef<NewOutcome | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const { marked, requestFocus } = useMarkedFields();
  const [problem, setProblem] = useState<OutcomeProblem | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { outcome, reason } = form;
  const ownTime = clock !== null && ownClockCountsOnJob(clock, jobId);
  const endsTime = ownTime && !needsReview(clock);

  const change = (part: Partial<OutcomeForm>): void => {
    if (running.current) return;
    latest.current = { ...latest.current, ...part };
    pressed.current = null;
    setForm(latest.current);
    setProblem(null);
    setFailure(null);
  };
  const save = async (report: NewOutcome['report']): Promise<string | null> => {
    const pressedFor = pressed.current ?? pressOutcome(report);
    // Retry the same report, but act on the clock shown for this tap.
    if (report.outcome === 'done' && endsTime && (await prepareEnd(clock)()) !== 'ended') return END_REFUSED;
    pressed.current = pressedFor;
    const result = pressed.current ? await onSave(pressed.current) : 'not_saved';
    if (result === 'not_saved') return NOT_SAVED;
    if (result === 'decided') tell(ALREADY_SENT);
    forWorker(() => router.dismissTo(`/einsatz/${jobId}`));
    return null;
  };
  const submit = async (): Promise<void> => {
    if (!canSubmit || running.current) return;
    const { report, problem: missing } = reportOf(jobId, latest.current);
    setProblem(missing);
    if (!report) {
      if (missing === 'reason') announceToWorker(OUTCOME_PROBLEMS.reason);
      if (missing) requestFocus();
      return;
    }
    running.current = true;
    setBusy(true);
    setFailure(null);
    const error = await save(report);
    if (!error) return; // Stay busy until dismissal.
    setFailure(error);
    setBusy(false);
    running.current = false;
  };
  return (
    <DictationForm>
      <Choices
        title={OUTCOME_QUESTION}
        choices={OUTCOMES}
        words={VISIT_OUTCOME_LABELS}
        chosen={outcome}
        busy={busy}
        choose={(choice) => change({ outcome: choice })}
      >
        {outcome && <Text tone="quiet">{OUTCOME_EFFECTS[outcome]}</Text>}
      </Choices>
      {outcome === 'partial' && (
        <TextField
          ref={problem === 'openPoint' ? marked : null}
          label={OPEN_POINT}
          kind="lines"
          editable={!busy}
          initial={form.openPoint}
          maxLength={TEXT_LIMIT}
          onChange={(openPoint) => change({ openPoint })}
          error={problem === 'openPoint' ? OUTCOME_PROBLEMS.openPoint : undefined}
        />
      )}
      {outcome === 'not_possible' && (
        <Choices
          ref={problem === 'reason' ? marked : null}
          title={REASON}
          choices={JOB_VISIT_NOT_POSSIBLE_REASONS}
          words={VISIT_NOT_POSSIBLE_LABELS}
          chosen={reason}
          busy={busy}
          choose={(choice) => change({ reason: choice })}
        >
          {problem === 'reason' && <Text tone="danger">{OUTCOME_PROBLEMS.reason}</Text>}
          {reason && (
            <TextField
              ref={problem === 'note' ? marked : null}
              label={NOTE}
              kind="lines"
              editable={!busy}
              optional={reason !== 'other'}
              initial={form.note}
              maxLength={TEXT_LIMIT}
              onChange={(note) => change({ note })}
              error={problem === 'note' ? OUTCOME_PROBLEMS.note : undefined}
            />
          )}
        </Choices>
      )}
      {outcome === 'done' && pack && (
        <OutcomeGates
          gates={knownGates(pack, clock)}
          jobId={jobId}
          jobNumber={pack.job.jobNumber}
          endsTime={endsTime}
        />
      )}
      {outcome && outcome !== 'done' && ownTime && <Text tone="quiet">{TIME_RUNS_ON}</Text>}
      {failure && <Banner tone="error" message={failure} />}
      {outcome && canSubmit && (
        <Button
          label={outcome === 'done' && endsTime ? END_AND_FINISH : reportButton(outcome)}
          busy={busy}
          onPress={() => void submit()}
        />
      )}
    </DictationForm>
  );
}

const styles = StyleSheet.create({ wholeWidth: { marginHorizontal: -16 } });
