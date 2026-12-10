'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import type { SaveTextBlockInput } from '@/lib/price-catalog/action-schemas';
import {
  MAX_TEXT_BLOCK_CHARACTERS,
  parseTextBlockForm,
  TEXT_BLOCK_BODY_FIELD,
  TEXT_BLOCK_FAILURE_MESSAGES,
  TEXT_BLOCK_KIND_LABELS,
  TEXT_BLOCK_KINDS,
  TEXT_BLOCK_NAME_FIELD,
  textBlockFormOf,
  type TextBlockForm,
  type TextBlockKind,
  type TextBlockListEntry,
} from '@/lib/price-catalog/text-blocks';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const SAVE_FAILED = TEXT_BLOCK_FAILURE_MESSAGES.save_failed ?? '';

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
  onSave: (input: TextBlockSave) => Promise<ActionResult>,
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
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    void run(async () => {
      setError(null);
      const result = await onSave({
        textBlockId: entry?.id ?? null,
        expectedVersion: baseVersion,
        attemptKey,
        ...parsed.value,
      }).catch(() => null);
      if (!result?.success) {
        setError(
          result ? describeFailure(result.error, TEXT_BLOCK_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED,
        );
        return;
      }
      onClose();
    });
  };
  return { form, setForm, errors: attempted && !parsed.ok ? parsed.errors : {}, error, pending, submit };
}

/** „Textbaustein anlegen“ or „Textbaustein bearbeiten“: what it is for, its name and its text. */
export function TextBlockDialog({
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
  onSave: (input: TextBlockSave) => Promise<ActionResult>;
}) {
  const { form, setForm, errors, error, pending, submit } = useTextBlockSubmit(entry, kind, onSave, onClose);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} pending={pending}>
      <DialogContent size="2xl">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>{entry ? 'Textbaustein bearbeiten' : 'Textbaustein anlegen'}</DialogTitle>
            <DialogDescription>
              Ein Angebot übernimmt den Text als Kopie. Spätere Änderungen hier ändern kein Angebot.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <TextBlockFields form={form} setForm={setForm} errors={errors} pending={pending} />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Abbrechen
            </Button>
            <Button type="submit" pending={pending} disabled={pending}>
              {entry ? 'Speichern' : 'Textbaustein anlegen'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field label="Für" htmlFor="text-block-kind" required>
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
        <Field label="Name" htmlFor={TEXT_BLOCK_NAME_FIELD} required error={errors[TEXT_BLOCK_NAME_FIELD]}>
          <Input
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            placeholder="zum Beispiel Einleitung Wartung"
            disabled={pending}
          />
        </Field>
      </div>
      <Field label="Text" htmlFor={TEXT_BLOCK_BODY_FIELD} required error={errors[TEXT_BLOCK_BODY_FIELD]}>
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
