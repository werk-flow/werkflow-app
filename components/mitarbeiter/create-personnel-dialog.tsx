'use client';

import { UserRoundPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FormPair } from '@/components/shared/form-layout';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { toLocalDateString } from '@/lib/utils';
import { useCreatePersonnelDialogForm } from './use-create-personnel-dialog-form';

type CreatePersonnelForm = ReturnType<typeof useCreatePersonnelDialogForm>;

function CreatePersonnelDialogFields({ form }: { form: CreatePersonnelForm }) {
  const {
    firstName,
    setFirstName,
    lastName,
    handleLastNameChange,
    employeeNumber,
    handleEmployeeNumberChange,
    entryDate,
    setEntryDate,
    notes,
    setNotes,
    isSaving,
    lastNameError,
  } = form;

  return (
    <>
      <FormPair>
        <Field density="form" label="Vorname" htmlFor="personnel-first-name">
          <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} disabled={isSaving} />
        </Field>
        <Field density="form" label="Nachname" htmlFor="personnel-last-name" required error={lastNameError}>
          <Input
            value={lastName}
            onChange={(e) => handleLastNameChange(e.target.value)}
            disabled={isSaving}
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="Personalnummer" htmlFor="personnel-number">
          <Input
            placeholder="z. B. MA-001"
            value={employeeNumber}
            onChange={(e) => handleEmployeeNumberChange(e.target.value)}
            disabled={isSaving}
          />
        </Field>
        <Field density="form" label="Eintrittsdatum" htmlFor="personnel-entry-date">
          <DatePicker
            ariaLabel="Eintrittsdatum"
            value={entryDate ? new Date(`${entryDate}T00:00:00`) : undefined}
            onChange={(date) => setEntryDate(date ? toLocalDateString(date) : '')}
            disabled={isSaving}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notizen" htmlFor="personnel-notes">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={isSaving} />
      </Field>
    </>
  );
}

export function CreatePersonnelDialog() {
  const form = useCreatePersonnelDialogForm();
  const { open, isSaving, handleOpenChange, handleSubmit } = form;

  return (
    <>
      <Button
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => handleOpenChange(true)}
        variant="outline"
        size="default"
        className="gap-2"
      >
        <UserRoundPlus className="size-4" />
        <span className="sr-only sm:not-sr-only">Personalakte anlegen</span>
        <span className="sm:hidden" aria-hidden="true">
          Personalakte
        </span>
      </Button>
      <DialogLayout
        open={open}
        onOpenChange={handleOpenChange}
        size="md"
        title="Personalakte anlegen"
        description="Für zukünftige Mitarbeiter oder Personal ohne App-Zugang. Ein Zugang kann später über eine Einladung verknüpft werden."
        state={{
          kind: 'form',
          form: {
            kind: 'ready',
            onSubmit: (event) => void handleSubmit(event),
            submit: { label: 'Personalakte anlegen', pending: isSaving, pendingLabel: 'Wird angelegt…' },
            error: form.error,
            sections: [{ fields: <CreatePersonnelDialogFields form={form} /> }],
          },
        }}
      />
    </>
  );
}
