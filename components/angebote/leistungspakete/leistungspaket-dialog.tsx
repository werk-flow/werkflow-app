'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';

import { move } from '@/components/arbeitsvorlagen/work-template-editor-shared';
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
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import type { SavePackageInput } from '@/lib/price-catalog/action-schemas';
import {
  emptyPackageLine,
  PACKAGE_ADD_LINE_FIELD,
  PACKAGE_FAILURE_MESSAGES,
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

const SAVE_FAILED = PACKAGE_FAILURE_MESSAGES.save_failed ?? '';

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
  onSave: (input: SavePackageInput) => Promise<ActionResult>,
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
        packageId: entry?.id ?? null,
        expectedVersion: baseVersion,
        attemptKey,
        ...parsed.value,
      }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, PACKAGE_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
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
  entry,
  onClose,
  onSave,
}: {
  /** The Paket to edit; none creates a new one. */
  entry: PackageListEntry | null;
  onClose: () => void;
  onSave: (input: SavePackageInput) => Promise<ActionResult>;
}) {
  const { form, setForm, baseVersion, known, errors, error, pending, submit } = usePackageSubmit(
    entry,
    onSave,
    onClose,
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} pending={pending}>
      <DialogContent size="3xl">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>{entry ? 'Leistungspaket bearbeiten' : 'Leistungspaket anlegen'}</DialogTitle>
            <DialogDescription>
              {entry
                ? `Fassung ${String(baseVersion)}. Gespeichert wird eine neue Fassung; Angebote behalten ihre Positionen.`
                : 'Leistungen, Artikel und freie Positionen mit Mengen, die ein Titel im Angebot in einem Schritt übernimmt.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Name" htmlFor={PACKAGE_NAME_FIELD} required error={errors[PACKAGE_NAME_FIELD]}>
              <Input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                maxLength={200}
                autoComplete="off"
                placeholder="zum Beispiel Heizungswartung Gas-Brennwert"
                disabled={pending}
              />
            </Field>
            <PackageLines
              lines={form.lines}
              known={known}
              onChange={(lines) => setForm({ ...form, lines })}
              errors={errors}
              disabled={pending}
            />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Abbrechen
            </Button>
            <Button type="submit" pending={pending} disabled={pending}>
              {entry ? 'Speichern' : 'Leistungspaket anlegen'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
        <ol className="divide-y rounded-lg border">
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
              <Plus className="size-4" />
              {PACKAGE_LINE_KIND_LABELS[kind]}
            </Button>
          ))}
        </div>
        <ErrorText>{errors[PACKAGE_ADD_LINE_FIELD]}</ErrorText>
      </div>
    </>
  );
}
