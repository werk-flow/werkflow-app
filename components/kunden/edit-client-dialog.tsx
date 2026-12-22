'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { updateClient, type UpdateClientInput } from '@/lib/clients/actions';
import type { Client, ClientType } from '@/lib/jobs/types';
import { invoiceEmailError } from '@/lib/clients/invoice-delivery';
import type { InvoiceDelivery } from '@/lib/clients/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { ClientFormFields, type ClientFormValues } from './client-form-fields';

const ERROR_MESSAGES: Record<string, string> = {
  not_authorized: 'Du bist nicht berechtigt, Kunden zu verwalten.',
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

const OPTIONAL_TEXT_FIELDS = ['email', 'phone', 'address', 'notes', 'invoiceEmail'] as const;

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
  const [nameError, setNameError] = useState<string | null>(null);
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
      setNameError(null);
      setHasAttemptedSubmit(false);
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);
    setError(null);
    const nextNameError = values.name.trim() ? undefined : 'Bitte gib einen Namen ein.';
    setNameError(nextNameError ?? null);
    const errors = {
      'edit-client-name': nextNameError,
      'edit-client-invoice-email': invoiceEmailError(values.invoiceEmail),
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
    values,
    setters: {
      setName: (value: string) => change('name', value),
      setClientType: (value: ClientType) => change('clientType', value),
      setEmail: (value: string) => change('email', value),
      setPhone: (value: string) => change('phone', value),
      setAddress: (value: string) => change('address', value),
      setNotes: (value: string) => change('notes', value),
      setInvoiceEmail: (value: string) => change('invoiceEmail', value),
      setInvoiceDelivery: (value: InvoiceDelivery) => change('invoiceDelivery', value),
    },
    isLoading,
    error,
    nameError,
    setNameError,
    invoiceEmailError: hasAttemptedSubmit ? invoiceEmailError(values.invoiceEmail) : undefined,
    showNameError: hasAttemptedSubmit && nameError,
    handleSubmit,
  };
}

export function EditClientDialog(props: EditClientDialogProps) {
  const { open, onOpenChange } = props;
  const form = useEditClientForm(props);
  const { values, setters, isLoading, nameError } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isLoading}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Kunde bearbeiten</DialogTitle>
          <DialogDescription>Ändere die Daten des Kunden.</DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit} className="contents" noValidate>
          <DialogBody className="grid gap-4 py-4">
            <ClientFormFields
              idPrefix="edit-client"
              values={values}
              nameError={form.showNameError || undefined}
              invoiceEmailError={form.invoiceEmailError}
              onInvoiceEmailChange={setters.setInvoiceEmail}
              onInvoiceDeliveryChange={setters.setInvoiceDelivery}
              disabled={isLoading}
              onNameChange={(value) => {
                setters.setName(value);
                if (nameError) form.setNameError(null);
              }}
              onClientTypeChange={setters.setClientType}
              onEmailChange={setters.setEmail}
              onPhoneChange={setters.setPhone}
              onAddressChange={setters.setAddress}
              onNotesChange={setters.setNotes}
            />
            <ErrorText>{form.error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button pending={isLoading} type="submit" disabled={isLoading}>
              {isLoading ? 'Wird gespeichert…' : 'Speichern'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
