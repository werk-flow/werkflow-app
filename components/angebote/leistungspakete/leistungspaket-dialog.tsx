'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useStaleRecordGuard, type RetryStale } from '@/components/dokumente/stale-record-guard';

import { move } from '@/components/arbeitsvorlagen/work-template-editor-shared';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { usePendingTask } from '@/hooks/use-server-action';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import type { SavePackageInput } from '@/lib/price-catalog/action-schemas';
import {
  emptyPackageLine,
  PACKAGE_ADD_LINE_FIELD,
  PACKAGE_SAVE_FAILED,
  PACKAGE_NAME_FIELD,
  packageFormOf,
  parsePackageForm,
  type PackageForm,
} from '@/lib/price-catalog/package-form';
import {
  MAX_PACKAGE_LINES,
  PACKAGE_LINE_KIND_LABELS,
  PACKAGE_LINE_KINDS,
  type PackageListEntry,
} from '@/lib/price-catalog/packages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PackageLineFields } from './leistungspaket-line-fields';

function knownEntries(entry: PackageListEntry | null): JobEntityOption[] {
  return (entry?.lines ?? []).flatMap((line) =>
    line.entryId
      ? [{ value: line.entryId, label: line.number ? `${line.number} · ${line.name}` : line.name }]
      : [],
  );
}

/**
 * The dialog's text and its save: a press with a field at fault marks the
 * fields and focuses the first; a refused save keeps the text and names why.
 */
function usePackageSubmit(
  entry: PackageListEntry | null,
  onSave: (input: SavePackageInput) => Promise<string | null>,
  onClose: () => void,
) {
  const [form, setFormText] = useState<PackageForm>(() => packageFormOf(entry));
  // The version the text was filled from; a later list render does not move it.
  const [baseVersion] = useState(() => entry?.version ?? 0);
  // One key per text: a press repeated after a lost answer stores one version, and
  // a changed text after a refused or lost save is a new attempt, never the first one's replay.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const setForm = (next: PackageForm) => {
    setFormText(next);
    setAttemptKey(crypto.randomUUID());
  };
  // The stored lines' articles and Leistungen show their names before the picker reads them.
  const [known] = useState(() => knownEntries(entry));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();
  const parsed = parsePackageForm(form);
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
        packageId: entry?.id ?? null,
        expectedVersion: baseVersion,
        attemptKey,
        ...parsed.value,
      }).catch(() => PACKAGE_SAVE_FAILED);
      if (refusal !== null) {
        setError(refusal);
        return;
      }
      onClose();
    });
  };
  return {
    form,
    setForm,
    baseVersion,
    known,
    errors: attempted && !parsed.ok ? parsed.errors : {},
    error,
    pending,
    submit,
  };
}

/**
 * „Leistungspaket anlegen“, or „Leistungspaket bearbeiten“ of an active one:
 * its name and its lines in order. A save is the Paket's next version; offers
 * that used an earlier one keep their Positionen as they are.
 */
export function PackageDialog({
  retryStale,
  entry,
  onClose,
  onSave,
}: {
  /** The Paket to edit; none creates a new one. */
  entry: PackageListEntry | null;
  onClose: () => void;
  retryStale: RetryStale;
  /** Saves and answers null, or the sentence of the refusal. */
  onSave: (input: SavePackageInput) => Promise<string | null>;
}) {
  const { form, setForm, baseVersion, known, errors, error, pending, submit } = usePackageSubmit(
    entry,
    onSave,
    onClose,
  );
  const guard = useStaleRecordGuard(retryStale, submit);

  const name = (
    <Field
      density="form"
      label="Name"
      htmlFor={PACKAGE_NAME_FIELD}
      required
      error={errors[PACKAGE_NAME_FIELD]}
    >
      <Input
        value={form.name}
        onChange={(event) => setForm({ ...form, name: event.target.value })}
        maxLength={200}
        autoComplete="off"
        placeholder="zum Beispiel Heizungswartung Gas-Brennwert"
        disabled={pending}
      />
    </Field>
  );
  const lines = (
    <PackageLines
      lines={form.lines}
      known={known}
      onChange={(next) => setForm({ ...form, lines: next })}
      errors={errors}
      disabled={pending}
    />
  );

  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose()}
      size="form"
      title={entry ? 'Leistungspaket bearbeiten' : 'Leistungspaket anlegen'}
      description={
        entry
          ? `Fassung ${String(baseVersion)}. Gespeichert wird eine neue Fassung; Angebote behalten ihre Positionen.`
          : 'Leistungen, Artikel und freie Positionen mit Mengen, die ein Titel im Angebot in einem Schritt übernimmt.'
      }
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
          submit: { label: entry ? 'Speichern' : 'Leistungspaket anlegen', pending },
          error,
          sections: [{ fields: name }, { title: 'Inhalt', fields: lines }],
        },
      }}
    />
  );
}

/** The lines in order, each with its fields and order buttons, and adding a line of each kind. */
function PackageLines({
  lines,
  known,
  onChange,
  errors,
  disabled,
}: {
  lines: PackageForm['lines'];
  known: JobEntityOption[];
  onChange: (lines: PackageForm['lines']) => void;
  errors: Record<string, string | undefined>;
  disabled: boolean;
}) {
  const [nextKey, setNextKey] = useState(0);
  return (
    <>
      {lines.length > 0 && (
        <ol className="divide-y border-b">
          {lines.map((line, index) => (
            <PackageLineFields
              key={line.key}
              index={index}
              count={lines.length}
              line={line}
              known={known}
              onChange={(next) => onChange(lines.map((current, at) => (at === index ? next : current)))}
              onMove={(direction) => onChange(move(lines, index, direction))}
              onRemove={() => onChange(lines.filter((_line, at) => at !== index))}
              errors={errors}
              disabled={disabled}
            />
          ))}
        </ol>
      )}
      <div className="space-y-1">
        <div className="flex flex-wrap gap-2">
          {PACKAGE_LINE_KINDS.map((kind, at) => (
            <Button
              key={kind}
              {...(at === 0 && { id: PACKAGE_ADD_LINE_FIELD })}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || lines.length >= MAX_PACKAGE_LINES}
              onClick={() => {
                setNextKey(nextKey + 1);
                onChange([...lines, emptyPackageLine(`new-${String(nextKey + 1)}`, kind)]);
              }}
            >
              <Plus />
              {PACKAGE_LINE_KIND_LABELS[kind]}
            </Button>
          ))}
        </div>
        <ErrorText>{errors[PACKAGE_ADD_LINE_FIELD]}</ErrorText>
      </div>
    </>
  );
}
