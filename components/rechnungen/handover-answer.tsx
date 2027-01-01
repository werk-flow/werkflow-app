import { useRef, useState } from 'react';
import { Check, Send, MessageSquare } from 'lucide-react';
import { ANSWER_LOST, describeFailure } from '@werkflow/copy/action-messages';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { useGroupRead } from '@/hooks/use-group-read';
import { StaleRegion } from '@/components/shared/stale-region';
import { useServerAction } from '@/hooks/use-server-action';
import { useFormDraft } from '@/hooks/use-form-draft';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { recordAccountingAnswer } from '@/lib/accounting/handover-actions';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const required = 'Schreib kurz auf, was die Steuerberatung gesagt hat.';
const errors = {
  state_not_allowed: 'Jemand hat diese Übergabe inzwischen geändert. Lade die Seite neu.',
  reason_required: required,
  accounting_export_not_found: 'Diese Übergabe gibt es nicht mehr. Lade die Seite neu.',
};

type ReadStatus = ReturnType<typeof useGroupRead>['stale'];
function HandoverAnswerDialog(props: {
  stale: ReadStatus;
  canReject: boolean;
  description: string;
  pending: boolean;
  error: string | null;
  close: () => void;
  submit: (reason: string) => void;
}) {
  const { stale, canReject, description, pending, error, close, submit } = props;
  const form = useFormDraft(() => ({ reason: '' }));
  const [invalid, setInvalid] = useState(false);
  const reason = form.draft.reason.trim();
  const onSubmit = () => {
    if (!reason) {
      setInvalid(true);
      focusFirstInvalidField({ 'handover-reason': required });
      return;
    }
    submit(reason);
  };
  return (
    <DialogLayout
      open
      size="lg"
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Als abgelehnt eintragen"
      description={description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          error,
          onSubmit,
          feedback: stale.stale && (
            <StaleRegion stale onRetry={stale.onRetry}>
              {null}
            </StaleRegion>
          ),
          submit: {
            label: 'Als abgelehnt eintragen',
            pending,
            disabled: stale.stale,
            ...(!canReject && { blockedReason: errors.state_not_allowed }),
          },
          sections: [
            {
              fields: (
                <Field
                  density="form"
                  required
                  htmlFor="handover-reason"
                  label="Was hat die Steuerberatung gesagt?"
                  error={invalid ? required : null}
                >
                  <Textarea
                    rows={3}
                    value={form.draft.reason}
                    disabled={pending}
                    onBlur={() => setInvalid(!reason)}
                    onChange={(event) => {
                      form.edit({ reason: event.target.value });
                      setInvalid(false);
                    }}
                  />
                </Field>
              ),
            },
          ],
        },
      }}
    />
  );
}

type Answer = HandoverRead['allowedAnswers'][number];
function useAnswerWrite(batch: HandoverRead) {
  const [requested, setRequested] = useState<Answer>();
  const [saved, setSaved] = useState<Answer>();
  // An acceptance can arrive while a rejection is being saved. Only the requested event confirms it.
  const recorded = (state?: Answer) => batch.events.some((event) => event.state === state);
  const settle = useSettleOnChange(recorded(requested));
  const since = useRef(0);
  const { run, isPending, isSettling } = useServerAction(recordAccountingAnswer, {
    settle: async (result) => {
      if (result.success) {
        await settle(since.current);
        setRequested(undefined);
      }
    },
  });
  async function write(input: Parameters<typeof recordAccountingAnswer>[0]) {
    setRequested(input.state);
    since.current = settle.markChange();
    const result = await run(input).catch(() => null);
    if (result?.success) setSaved(input.state);
    else setRequested(undefined);
    return result;
  }
  const busy = isPending || isSettling;
  return { write, recorded, isPending, busy, unseen: !busy && saved !== undefined && !recorded(saved) };
}

export function useHandoverAnswer(
  organizationId: string,
  batch: HandoverRead,
  title: string,
  stale: ReadStatus,
) {
  const { write, recorded, isPending, busy, unseen } = useAnswerWrite(batch);
  const canReject = batch.allowedAnswers.some((state) => state === 'rejected');
  const attempt = usePayloadAttemptKey();
  const { showBanner } = useBanner();
  const [dialog, setDialog] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ state: Answer; message: string } | null>(null);
  // Once the answer is recorded, by this save or a colleague's, its failure no longer matters.
  const error = failure && !recorded(failure.state) ? failure.message : null;
  function close() {
    setDialog(null);
    setFailure(null);
  }
  async function save(state: Answer, reason?: string) {
    setFailure(null);
    const payload = { organizationId, exportId: batch.id, state, ...(reason && { reason }) };
    const result = await write({ ...payload, attemptKey: attempt.keyFor(JSON.stringify(payload)) });
    if (!result?.success) {
      const message = result ? describeFailure(result.error, errors, ANSWER_LOST) : ANSWER_LOST;
      setFailure({ state, message });
      return;
    }
    attempt.settle();
    close();
    showBanner({ variant: 'success', message: 'Die Angaben wurden gespeichert.' });
  }
  const reject = {
    id: 'reject',
    icon: MessageSquare,
    label: batch.state === 'accepted' ? 'Doch abgelehnt' : 'Abgelehnt',
    disabled: busy,
    onClick: () => {
      setFailure(null);
      setDialog(
        `Übergabe ${batch.number}, ${title}. Danach kannst du eine korrigierte Übergabe erstellen. Kein Beleg geht verloren oder doppelt raus.`,
      );
    },
  };
  const action = (id: 'handed_over' | 'accepted', label: string, icon: typeof Send) => ({
    id,
    label,
    icon,
    pending: busy && !dialog,
    disabled: busy,
    onClick: () => save(id),
  });
  return {
    unseen,
    canReject,
    error: dialog ? null : error,
    reject,
    handover: action('handed_over', 'Als übergeben eintragen', Send),
    accept: action('accepted', 'Angenommen', Check),
    dialog: dialog && (
      <HandoverAnswerDialog
        canReject={canReject}
        stale={stale}
        description={dialog}
        close={close}
        pending={isPending}
        error={error}
        submit={(reason) => void save('rejected', reason)}
      />
    ),
  };
}
