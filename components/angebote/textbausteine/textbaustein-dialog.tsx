'use client';

import { useState } from 'react';
import { useStaleRecordGuard, type RetryStale } from '@/components/dokumente/stale-record-guard';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { usePendingTask } from '@/hooks/use-server-action';
import type { SaveTextBlockInput } from '@/lib/price-catalog/action-schemas';
import {
  MAX_TEXT_BLOCK_CHARACTERS,
  parseTextBlockForm,
  TEXT_BLOCK_BODY_FIELD,
  TEXT_BLOCK_SAVE_FAILED,
  TEXT_BLOCK_KIND_LABELS,
  TEXT_BLOCK_KINDS,
  TEXT_BLOCK_NAME_FIELD,
  textBlockFormOf,
  type TextBlockForm,
  type TextBlockKind,
  type TextBlockListEntry,
} from '@/lib/price-catalog/text-blocks';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { KIND_FILTER } from './textbausteine-columns';

/** What the dialog saves; the list adds the organization that rendered it. */
export type TextBlockSave = Omit<SaveTextBlockInput, 'organizationId'>;

/**
 * The dialog's text and its save. A press with a field at fault marks the
 * fields and focuses the first; a refused save keeps the text and names why.
 * One key per text: a repeat after a lost answer answers the first save, and a
 * changed text is a new attempt.
 */
function useTextBlockSubmit(
  entry: TextBlockListEntry | null,
  kind: TextBlockKind,
  onSave: (input: TextBlockSave) => Promise<string | null>,
  onClose: () => void,
) {
  const [form, setFormText] = useState<TextBlockForm>(() => textBlockFormOf(entry, kind));
  // The version the text was filled from; a later list render does not move it.
  const [baseVersion] = useState(() => entry?.version ?? 0);
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();
  const parsed = parseTextBlockForm(form);
  const setForm = (next: TextBlockForm) => {
    setFormText(next);
    setAttemptKey(crypto.randomUUID());
  };
  const submit = () => {
    setAttempted(true);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    void run(async () => {
      setError(null);
      // A refused save names its reason here; the list has taken its row back.
      const refusal = await onSave({
        textBlockId: entry?.id ?? null,
        expectedVersion: baseVersion,
        attemptKey,
        ...parsed.value,
      }).catch(() => TEXT_BLOCK_SAVE_FAILED);
      if (refusal !== null) {
        setError(refusal);
        return;
      }
      onClose();
    });
  };
  return { form, setForm, errors: attempted && !parsed.ok ? parsed.errors : {}, error, pending, submit };
}

/** „Textbaustein anlegen“ or „Textbaustein bearbeiten“: what it is for, its name and its text. */
export function TextBlockDialog({
  retryStale,
  entry,
  kind,
  onClose,
  onSave,
}: {
  /** The Textbaustein to edit; none creates a new one. */
  entry: TextBlockListEntry | null;
  /** What a new one is for: the list's chosen kind, else the opening. */
  kind: TextBlockKind;
  onClose: () => void;
  retryStale: RetryStale;
  /** Saves and answers null, or the sentence of the refusal. */
  onSave: (input: TextBlockSave) => Promise<string | null>;
}) {
  const { form, setForm, errors, error, pending, submit } = useTextBlockSubmit(entry, kind, onSave, onClose);
  const guard = useStaleRecordGuard(retryStale, submit);
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="form"
      title={entry ? 'Textbaustein bearbeiten' : 'Textbaustein anlegen'}
      description="Ein Angebot übernimmt den Text als Kopie. Spätere Änderungen hier ändern kein Angebot."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => {
            event.preventDefault();
            guard.onWrite();
          },
          feedback: guard.feedback,
          submit: { label: entry ? 'Speichern' : 'Textbaustein anlegen', pending },
          error,
          sections: [
            { fields: <TextBlockFields form={form} setForm={setForm} errors={errors} pending={pending} /> },
          ],
        },
      }}
    />
  );
}

/** What the Textbaustein is for, its name and its text. */
function TextBlockFields({
  form,
  setForm,
  errors,
  pending,
}: {
  form: TextBlockForm;
  setForm: (form: TextBlockForm) => void;
  errors: Record<string, string | undefined>;
  pending: boolean;
}) {
  return (
    <>
      <FormPair>
        <Field density="form" label={KIND_FILTER.label} htmlFor="text-block-kind" required>
          <Select
            value={form.kind}
            onValueChange={(value) => {
              const next = TEXT_BLOCK_KINDS.find((candidate) => candidate === value);
              if (next) setForm({ ...form, kind: next });
            }}
            disabled={pending}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TEXT_BLOCK_KINDS.map((candidate) => (
                <SelectItem key={candidate} value={candidate}>
                  {TEXT_BLOCK_KIND_LABELS[candidate]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field
          density="form"
          label="Name"
          htmlFor={TEXT_BLOCK_NAME_FIELD}
          required
          error={errors[TEXT_BLOCK_NAME_FIELD]}
        >
          <Input
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            placeholder="zum Beispiel Einleitung Wartung"
            disabled={pending}
          />
        </Field>
      </FormPair>
      <Field
        density="form"
        label="Text"
        htmlFor={TEXT_BLOCK_BODY_FIELD}
        required
        error={errors[TEXT_BLOCK_BODY_FIELD]}
      >
        <Textarea
          value={form.body}
          onChange={(event) => setForm({ ...form, body: event.target.value })}
          maxLength={MAX_TEXT_BLOCK_CHARACTERS}
          rows={8}
          disabled={pending}
        />
      </Field>
    </>
  );
}
