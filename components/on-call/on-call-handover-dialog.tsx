'use client';

import { useState, type FormEvent, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { SettleOnChange } from '@/hooks/use-settle-on-change';
import { usePendingTask } from '@/hooks/use-server-action';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  formatBerlinDateTimeInput,
  parseBerlinDateTimeInput,
  tomorrowMorningInBerlin,
} from '@werkflow/domain/berlin';
import { handOverOnCallShift } from '@/lib/on-call/actions';
import type { OnCallPerson, OnCallShift } from '@/lib/on-call/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { keepFocusOffSubmit } from '@/lib/ui/submit-focus';

import { OnCallLabelField, OnCallNoteField, OnCallPeopleField, OverlapNotice } from './on-call-form-fields';
import { memberNames, ON_CALL_FAILURE_MESSAGES } from './on-call-labels';

const HANDOVER_FAILURE_MESSAGES = {
  ...ON_CALL_FAILURE_MESSAGES,
  on_call_shift_changed:
    'Jemand hat diese Bereitschaft gerade geändert. Wähle sie unter „Laufende Bereitschaft“ erneut aus und prüfe Ende und Bereich.',
};

type HandoverDialogProps = {
  organizationId: string;
  /** The shifts running now; the dialog opens only with one or more. */
  running: readonly OnCallShift[];
  people: readonly OnCallPerson[];
  settle: SettleOnChange;
  staleNotice?: ReactElement | null;
  onClose: () => void;
};

/** The running shift's planned end while it lies ahead, else tomorrow 07:00. */
function defaultEnd(shift: OnCallShift | undefined): string {
  return shift && Date.parse(shift.endsAt) > Date.now()
    ? formatBerlinDateTimeInput(shift.endsAt)
    : tomorrowMorningInBerlin(new Date(), 7);
}

function useHandoverForm({ organizationId, running, settle, onClose }: Omit<HandoverDialogProps, 'people'>) {
  const [nextShiftId] = useState(() => crypto.randomUUID());
  // A refresh can end the selection, but only a choice can adopt a newer version and its defaults.
  const [selected, setSelected] = useState(running[0]);
  const current = running.some((shift) => shift.id === selected?.id) ? selected : undefined;
  const [endsAt, setEndsAt] = useState(() => defaultEnd(selected));
  const [label, setLabel] = useState(selected?.label ?? '');
  const [note, setNote] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [attempted, setAttempted] = useState(false);
  // The values the overlap question was asked for; a change asks again.
  const [overlapAskedFor, setOverlapAskedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const { showBanner } = useBanner();
  const now = useWallClockTick(60_000);

  const nextEnd = parseBerlinDateTimeInput(endsAt);
  const overlapKey = `${selected?.id}|${endsAt}|${label.trim()}`;
  const overlapAsked = overlapAskedFor === overlapKey;
  const errors = {
    'on-call-handover-current': current ? undefined : 'Bitte wähle die laufende Bereitschaft.',
    'on-call-handover-people': memberIds.length > 0 ? undefined : 'Bitte wähle, wer übernimmt.',
    'on-call-handover-end-date': !nextEnd
      ? 'Bitte gib das Ende an.'
      : nextEnd.getTime() <= now
        ? 'Das Ende muss in der Zukunft liegen.'
        : undefined,
  };

  function chooseCurrent(id: string): void {
    const shift = running.find((candidate) => candidate.id === id);
    setSelected(shift);
    setError(null);
    setLabel(shift?.label ?? '');
    setEndsAt(defaultEnd(shift));
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    setAttempted(true);
    setError(null);
    if (focusFirstInvalidField(errors) || !current || !nextEnd) return;
    keepFocusOffSubmit(event.currentTarget, 'on-call-handover-people');
    run(async () => {
      const since = settle.markChange();
      const result = await handOverOnCallShift({
        organizationId,
        shiftId: current.id,
        expectedVersion: current.version,
        nextShiftId,
        nextEndsAt: nextEnd.toISOString(),
        nextLabel: label,
        handoverNote: note,
        memberIds,
        confirmOverlap: overlapAsked,
      });
      if (!result.success) {
        if (result.error === 'on_call_shift_overlaps') setOverlapAskedFor(overlapKey);
        else setError(describeFailure(result, HANDOVER_FAILURE_MESSAGES, 'Die Übergabe hat nicht geklappt.'));
        return;
      }
      onClose();
      showBanner({ variant: 'success', message: 'Bereitschaft übergeben.' });
      await settle(since);
    }).catch(() => setError('Die Antwort kam nicht an. Versuche es erneut; gespeichert wird nur einmal.'));
  }

  return {
    current,
    chooseCurrent,
    endsAt,
    setEndsAt,
    label,
    setLabel,
    note,
    setNote,
    memberIds,
    setMemberIds,
    fieldErrors: attempted ? errors : null,
    overlapAsked,
    error,
    isPending,
    submit,
  };
}

/** The shift that ends now, then who takes over, until when, for which area, with the note. */
function HandoverFields({
  form,
  running,
  people,
}: Pick<HandoverDialogProps, 'running' | 'people'> & {
  form: ReturnType<typeof useHandoverForm>;
}): ReactElement {
  const { fieldErrors } = form;
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label="Laufende Bereitschaft"
          htmlFor="on-call-handover-current"
          required
          error={fieldErrors?.['on-call-handover-current']}
        >
          <SearchableSelect
            value={form.current?.id ?? ''}
            onChange={form.chooseCurrent}
            options={running.map((shift) => ({
              value: shift.id,
              label: memberNames(shift.members),
              description: shift.label ?? undefined,
            }))}
            placeholder="Bereitschaft wählen"
            searchPlaceholder="Person suchen…"
            emptyMessage="Keine laufende Bereitschaft"
          />
        </Field>
        <OnCallPeopleField
          id="on-call-handover-people"
          people={people}
          selectedIds={form.memberIds}
          onChange={form.setMemberIds}
          error={fieldErrors?.['on-call-handover-people']}
        />
      </FormPair>
      <FormPair>
        <Field
          density="form"
          label="Bis"
          htmlFor="on-call-handover-end-date"
          required
          error={fieldErrors?.['on-call-handover-end-date']}
        >
          <DateTimeField
            idPrefix="on-call-handover-end"
            value={form.endsAt}
            onChange={form.setEndsAt}
            dateAriaLabel="Datum des Endes"
            invalid={Boolean(fieldErrors?.['on-call-handover-end-date'])}
          />
        </Field>
        <OnCallLabelField id="on-call-handover-label" value={form.label} onChange={form.setLabel} />
      </FormPair>
      <OnCallNoteField id="on-call-handover-note" value={form.note} onChange={form.setNote} />
    </>
  );
}

export function OnCallHandoverDialog(props: HandoverDialogProps): ReactElement {
  const form = useHandoverForm(props);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && props.onClose()}
      title="Bereitschaft übergeben"
      description="Die laufende Bereitschaft endet jetzt, die nächste beginnt sofort mit deiner Notiz."
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            { fields: <HandoverFields form={form} running={props.running} people={props.people} /> },
          ],
          onSubmit: form.submit,
          submit: {
            label: form.overlapAsked ? 'Trotzdem übergeben' : 'Jetzt übergeben',
            disabled: Boolean(props.staleNotice),
            pending: form.isPending,
          },
          feedback:
            props.staleNotice ??
            (form.overlapAsked && (
              <OverlapNotice label={form.label} confirmation="Übergib trotzdem, wenn beide gelten sollen." />
            )),
          error: form.error,
        },
      }}
    />
  );
}
