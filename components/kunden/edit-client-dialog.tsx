'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { updateClient, type UpdateClientInput } from '@/lib/clients/actions';
import type { Client } from '@/lib/jobs/types';
import { invoiceEmailError } from '@/lib/clients/invoice-delivery';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { clientFormSections, CUSTOMER_NUMBER_TAKEN, type ClientFormValues } from './client-form-fields';

const ERROR_MESSAGES: Record<string, string> = {
  not_authorized: 'Du bist nicht berechtigt, Kunden zu verwalten.',
  customer_number_taken: CUSTOMER_NUMBER_TAKEN,
  name_required: 'Bitte gib einen Namen ein.',
  client_not_found: 'Kunde nicht gefunden.',
  no_changes: 'Keine Änderungen vorgenommen.',
  update_failed: 'Fehler beim Aktualisieren des Kunden.',
};

interface EditClientDialogProps {
  client: Client;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires after the server confirmed; the list marks the row until refreshed props land. */
  onSaved?: () => void;
}

const OPTIONAL_TEXT_FIELDS = [
  'customerNumber',
  'email',
  'phone',
  'address',
  'notes',
  'invoiceEmail',
] as const;

/** An emptied field is a change; an untouched one stays out, so it never overwrites another session's edit. */
function clientEditInput(values: ClientFormValues, original: ClientFormValues): UpdateClientInput {
  const input: UpdateClientInput = { name: values.name.trim(), clientType: values.clientType };
  for (const field of OPTIONAL_TEXT_FIELDS) {
    const value = values[field].trim();
    if (value !== original[field].trim()) input[field] = value;
  }
  if (values.invoiceDelivery !== original.invoiceDelivery) input.invoiceDelivery = values.invoiceDelivery;
  return input;
}

function clientEditDraft(client: Client): { values: ClientFormValues; original: ClientFormValues } {
  const values: ClientFormValues = {
    name: client.name,
    customerNumber: client.customerNumber ?? '',
    clientType: client.clientType,
    email: client.email ?? '',
    phone: client.phone ?? '',
    address: client.address ?? '',
    notes: client.notes ?? '',
    invoiceEmail: client.invoiceEmail ?? '',
    invoiceDelivery: client.invoiceDelivery,
  };
  return { values, original: values };
}

/** The edit form keeps its opening snapshot when another session refreshes the client. */
function useEditClientForm({ client, open, onOpenChange, onSaved }: EditClientDialogProps) {
  const [draft, setDraft] = useState(() => clientEditDraft(client));
  const { values, original } = draft;
  const change = <Field extends keyof ClientFormValues>(field: Field, value: ClientFormValues[Field]) =>
    setDraft({ ...draft, values: { ...values, [field]: value } });
  const { run: runUpdate, isPending: isLoading } = useServerAction(updateClient);
  const [error, setError] = useState<string | null>(null);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const router = useRouter();
  const { showBanner } = useBanner();

  // Every opening, and another client while open, refills the form during render, never in an
  // effect. A refreshed object of the same client keeps what the user typed.
  const [resetFor, setResetFor] = useState({ open: false, clientId: client.id });
  if (open !== resetFor.open || client.id !== resetFor.clientId) {
    setResetFor({ open, clientId: client.id });
    if (open) {
      setDraft(clientEditDraft(client));
      setError(null);
      setHasAttemptedSubmit(false);
    }
  }

  const nameError = values.name.trim() ? undefined : ERROR_MESSAGES.name_required;
  const deliveryError = invoiceEmailError(values.invoiceEmail);
  const handleSubmit = async () => {
    setHasAttemptedSubmit(true);
    setError(null);
    const errors = {
      'edit-client-name': nameError,
      'edit-client-invoice-email': deliveryError,
    };
    if (focusFirstInvalidField(errors)) return;

    try {
      const input = clientEditInput(values, original);

      const result = await runUpdate(client.id, input);

      if (result.success) {
        onOpenChange(false);
        onSaved?.();
        showBanner({ variant: 'success', message: 'Kunde gespeichert.' });
        router.refresh();
      } else {
        setError(describeFailure(result.error, ERROR_MESSAGES, 'Unbekannter Fehler'));
      }
    } catch {
      setError('Ein unerwarteter Fehler ist aufgetreten.');
    }
  };

  return {
    kind: 'ready' as const,
    sections: clientFormSections({
      idPrefix: 'edit-client',
      values,
      change,
      disabled: isLoading,
      nameError: hasAttemptedSubmit ? nameError : undefined,
      invoiceEmailError: hasAttemptedSubmit ? deliveryError : undefined,
    }),
    onSubmit: handleSubmit,
    error,
    submit: { label: 'Speichern', pendingLabel: 'Wird gespeichert…', pending: isLoading },
  };
}

export function EditClientDialog(props: EditClientDialogProps) {
  const form = useEditClientForm(props);
  return (
    <DialogLayout
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Kunde bearbeiten"
      description="Ändere die Daten des Kunden."
      size="form"
      state={{ kind: 'form', form }}
    />
  );
}
