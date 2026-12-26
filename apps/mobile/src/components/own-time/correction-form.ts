import { addLocalDays } from '@werkflow/domain/berlin';
import { useRef, useState } from 'react';
import type { TextFieldHandle } from '@/components/ui/text-field';
import { CORRECTION_FAILURES, CORRECTION_FILED, REASON_PROBLEMS, TIME_PROBLEMS } from '@/own-time-messages';
import {
  checkedInput,
  recordedInput,
  type CorrectionInput,
  type CorrectionResult,
} from '@/own-time/correction';
import type { Correction } from '@/own-time/correction-payload';
import type { OwnEntry } from '@/own-time/own-time';

/** The form of one correction: what is typed, its problems from the first try on, and the request that runs. */
export function useCorrectionForm({
  entry,
  createId,
  send,
  announce,
  leave,
}: {
  entry: OwnEntry;
  createId: () => string;
  send: (operationId: string, correction: Correction) => Promise<CorrectionResult>;
  announce: (message: string) => void;
  /** Closes the form once the request is filed. */
  leave: () => void;
}) {
  // One operation for every try of this form: a try whose answer got lost is not filed twice.
  const [operationId] = useState(createId);
  const [recorded] = useState(() => recordedInput(entry));
  const [input, setInput] = useState(recorded);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const time = useRef<TextFieldHandle>(null);
  const reason = useRef<TextFieldHandle>(null);
  /** What the fields last told and whether a request runs, ahead of the drawing (components/sign-in-form.ts). */
  const newest = useRef(input);
  const running = useRef(false);

  const change = (changed: Partial<CorrectionInput>): void => {
    newest.current = { ...newest.current, ...changed };
    setInput(newest.current);
  };
  const { problems } = checkedInput(entry, input);

  async function submit(): Promise<void> {
    if (running.current) return;
    setTried(true);
    setFailure(null);
    const checked = checkedInput(entry, newest.current);
    if (!checked.correction) {
      (checked.problems.time ? time : reason).current?.focus();
      return;
    }
    running.current = true;
    setBusy(true);
    const result = await send(operationId, checked.correction);
    running.current = false;
    setBusy(false);
    if (result === 'ended') return;
    announce(result === 'filed' ? CORRECTION_FILED : CORRECTION_FAILURES[result]);
    if (result === 'filed') leave();
    else setFailure(CORRECTION_FAILURES[result]);
  }

  return {
    recorded,
    day: input.day,
    stepDay: (days: 1 | -1) => change({ day: addLocalDays(newest.current.day, days) }),
    time: {
      ref: time,
      onChange: (typed: string) => change({ time: typed }),
      error: tried && problems?.time ? TIME_PROBLEMS[problems.time] : undefined,
    },
    reason: {
      ref: reason,
      onChange: (typed: string) => change({ reason: typed }),
      error: tried && problems?.reason ? REASON_PROBLEMS[problems.reason] : undefined,
    },
    busy,
    failure,
    submit,
  };
}
